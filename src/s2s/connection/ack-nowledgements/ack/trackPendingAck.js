'use strict';

const {
    decodeHeader,
    HEADER_SIZE
} = require('../../../protocol/frame/frame.js');

const trackPendingAck = (
    connection,
    messageId,
    frame,
    
    action = null
) => {
    if (
        !Buffer.isBuffer(messageId) ||
        messageId.length !== 16
    ) {
        throw new TypeError(
            'IRIS pending ACK messageId must be a 16-byte Buffer'
        );
    }

    if (
        !Buffer.isBuffer(frame) ||
        frame.length < HEADER_SIZE
    ) {
        throw new TypeError(
            'IRIS pending ACK frame must be a valid Buffer'
        );
    }

    const id = messageId.toString('hex');

    if (connection.pendingAcks.has(id)) {
        console.error(
            `[IRIS] Duplicate pending ACK messageId: ${id}`
        );

        connection.socket.destroy();
        return false;
    }

    if (
        connection.pendingAcks.size >=
        connection.maxPendingAcks
    ) {
        console.error(
            '[IRIS] S2S pending ACK limit exceeded'
        );

        connection.socket.destroy();
        return false;
    }

    const header = decodeHeader(frame);

    const expectedLength =
        HEADER_SIZE + header.payloadLength;

    if (
        frame.length !== expectedLength ||
        !header.messageId.equals(messageId)
    ) {
        throw new Error(
            'IRIS pending ACK frame metadata mismatch'
        );
    }

    const now = Date.now();

    connection.pendingAcks.set(id, {
        sequence: header.sequence,
        messageId: Buffer.from(messageId),
        createdAt: now,
        lastSentAt: now,
        attempts: 1,
        type: header.type,
        version: header.version,
        flags: header.flags,
        payload: Buffer.from(
            frame.subarray(HEADER_SIZE, expectedLength)
        ),
        action
    });

    return true;
};

module.exports = trackPendingAck;