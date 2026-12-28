'use strict';

const crypto = require('node:crypto');

function fingerprint(frame) {
    const metadata = Buffer.alloc(8);

    metadata.writeUInt8(frame.version, 0);
    metadata.writeUInt8(frame.type, 1);
    metadata.writeUInt16BE(frame.flags, 2);
    metadata.writeUInt32BE(frame.payload.length, 4);

    return crypto
        .createHash('sha256')
        .update(metadata)
        .update(frame.payload)
        .digest('hex');
}

const isDuplicate = (connection, frame) => {
    if (
        !frame ||
        !Buffer.isBuffer(frame.messageId) ||
        frame.messageId.length !== 16 ||
        !Buffer.isBuffer(frame.payload)
    ) {
        connection.socket.destroy();
        return false;
    }

    const id = frame.messageId.toString('hex');
    const previous = connection.messageIds.get(id);

    if (!previous) {
        return false;
    }

    const currentFingerprint = fingerprint(frame);

    if (previous.fingerprint !== currentFingerprint) {
        console.error(
            `[IRIS] Message ID reuse with different content: ${id}`
        );

        connection.socket.destroy();
        return false;
    }

    console.log(
        `[IRIS] Duplicate message ignored: ${id}`
    );

    return true;
};

const markProcessed = (connection, frame) => {
    const id = frame.messageId.toString('hex');

    if (connection.messageIds.has(id)) {
        return;
    }

    connection.messageIds.set(id, {
        fingerprint: fingerprint(frame),
        processedAt: Date.now()
    });

    if (
        connection.messageIds.size >
        connection.maxMessageIds
    ) {
        const oldest =
            connection.messageIds.keys().next().value;

        connection.messageIds.delete(oldest);
    }
};

module.exports = {
    isDuplicate,
    markProcessed
};