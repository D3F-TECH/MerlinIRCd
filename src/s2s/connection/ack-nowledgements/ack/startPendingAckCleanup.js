
'use strict';

const {
    encodeFrame
} = require('../../../protocol/frame/frame.js');

const RETRY_DELAYS = [
    1_000,
    2_000,
    4_000
];

const MAX_ATTEMPTS = 4;
const CHECK_INTERVAL = 250;

const failConnection = (connection, pending, reason) => {
    console.error(
        `[IRIS] S2S ACK delivery failed: ` +
        `${pending.messageId?.toString('hex') ?? 'unknown'} ` +
        `type=0x${pending.type?.toString(16) ?? 'unknown'} ` +
        `attempts=${pending.attempts ?? 1} ` +
        `reason=${reason}`
    );

    connection.pendingAcks.clear();

    if (
        connection.state === 'closed' ||
        connection.state === 'closing'
    ) {
        return;
    }

    if (typeof connection.destroy === 'function') {
        connection.destroy();
        return;
    }

    if (
        connection.socket &&
        !connection.socket.destroyed &&
        typeof connection.socket.destroy === 'function'
    ) {
        connection.socket.destroy();
    }
};

function retryPendingAck(connection, messageId, pending, now) {
    const retryDelay = RETRY_DELAYS[pending.attempts - 1];

    if (
        retryDelay === undefined ||
        now - pending.lastSentAt < retryDelay
    ) {
        return;
    }

    let retryFrame;

    try {
        retryFrame = encodeFrame({
            version: pending.version,
            type: pending.type,
            flags: pending.flags,
            sequence: connection.nextSendSequence(),
            messageId: pending.messageId,
            payload: pending.payload
        });
    } catch (error) {
        console.error(
            '[IRIS] Failed to construct ACK retry:',
            error.message
        );

        failConnection(
            connection,
            pending,
            'retry frame construction failed'
        );
        return;
    }

    try {
        const sent = connection.sendFrame(
            retryFrame,
            pending.action
        );

        if (!sent) {
            failConnection(
                connection,
                pending,
                'retry send returned false'
            );
            return;
        }
connection.ackRetryCount =
    (connection.ackRetryCount || 0) + 1;
        pending.attempts++;
        pending.lastSentAt = now;

        console.warn(
            `[IRIS] S2S ACK retry sent: ${messageId} ` +
            `attempt=${pending.attempts}/${MAX_ATTEMPTS} ` +
            `sequence=${connection.sendSequence - 1n}`
        );
    } catch (error) {
        console.error(
            '[IRIS] S2S ACK retry failed:',
            error.message
        );

        failConnection(
            connection,
            pending,
            `retry send threw: ${error.message}`
        );
    }
}

const startPendingAckCleanup = connection => {
    if (connection.pendingAckCleanupInterval) {
        return;
    }

    connection.pendingAckCleanupInterval = setInterval(() => {
        const now = Date.now();

        for (const [messageId, pending] of connection.pendingAcks) {
            if (
                now - pending.createdAt >=
                connection.pendingAckTimeout
            ) {
                failConnection(
                    connection,
                    pending,
                    `timeout: ${messageId}`
                );

                break;
            }

            if (pending.attempts >= MAX_ATTEMPTS) {
                continue;
            }

            retryPendingAck(
                connection,
                messageId,
                pending,
                now
            );

            if (
                connection.state === 'closed' ||
                connection.state === 'closing' ||
                connection.socket?.destroyed
            ) {
                break;
            }
        }
    }, CHECK_INTERVAL);

    connection.pendingAckCleanupInterval.unref?.();
};

module.exports = startPendingAckCleanup;