'use strict';

const {
    TYPES,
    encodeFrame
} = require('../protocol/frame/frame.js');

const {
    encodeFields,
    decodeFields
} = require('../protocol/tlv/tlv.js');

const FIELDS = {
    SERVER_ID: 0x01,
    CLIENT_ID: 0x02,
    SENDER_SERVER_ID: 0x03
};

function encodeClientRemove(
    {
        serverId,
        clientId,
        senderServerId = serverId
    },
    messageId,
    sequence = 0n
) {
    for (const [name, value] of Object.entries({
        serverId,
        clientId,
        senderServerId
    })) {
        if (typeof value !== 'string' || !value.trim()) {
            throw new Error(
                `IRIS CLIENT_REMOVE requires valid ${name}`
            );
        }
    }

    if (!Buffer.isBuffer(messageId) || messageId.length !== 16) {
        throw new TypeError(
            'IRIS CLIENT_REMOVE messageId must be a 16-byte Buffer'
        );
    }

    const payload = encodeFields([
        { type: FIELDS.SERVER_ID, value: serverId },
        { type: FIELDS.CLIENT_ID, value: clientId },
        { type: FIELDS.SENDER_SERVER_ID, value: senderServerId }
    ]);

    return encodeFrame({
        type: TYPES.CLIENT_REMOVE,
        messageId,
        sequence,
        payload
    });
}

function decodeClientRemove(payload) {
    const fields = decodeFields(payload);

    const result = {
        serverId: null,
        clientId: null,
        senderServerId: null
    };

    const fieldNames = {
        [FIELDS.SERVER_ID]: 'serverId',
        [FIELDS.CLIENT_ID]: 'clientId',
        [FIELDS.SENDER_SERVER_ID]: 'senderServerId'
    };

    const seen = new Set();

    for (const field of fields) {
        const name = fieldNames[field.type];

        if (!name) continue;

        if (seen.has(field.type)) {
            throw new Error(
                `IRIS CLIENT_REMOVE duplicate field: 0x${field.type.toString(16)}`
            );
        }

        seen.add(field.type);
        result[name] = field.value.toString('utf8');
    }

    for (const [name, value] of Object.entries(result)) {
        if (typeof value !== 'string' || !value.trim()) {
            throw new Error(
                `IRIS CLIENT_REMOVE missing required field: ${name}`
            );
        }
    }

    return result;
}

module.exports = {
    FIELDS,
    encodeClientRemove,
    decodeClientRemove
};
