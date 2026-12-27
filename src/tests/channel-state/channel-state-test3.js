
const assert = require('assert');

const {
    FIELDS,
    decodeChannelState
} = require('../../s2s/messages/channel-state');

const {
    encodeFields
} = require('../../s2s/protocol/tlv/tlv');

function createValidPayload() {
    return encodeFields([
        { type: FIELDS.CHANNEL, value: '#test' },
        { type: FIELDS.STATE, value: 'active' },
        { type: FIELDS.ORIGIN_SERVER_ID, value: 'iris-01' },
        { type: FIELDS.REVISION, value: '1' }
    ]);
}

const decoded = decodeChannelState(createValidPayload());

assert.strictEqual(decoded.channel, '#test');
assert.strictEqual(decoded.originServerId, 'iris-01');
assert.strictEqual(decoded.revision, 1);

console.log('[PASS] Normal CHANNEL_STATE accepted');

const duplicatePayload = encodeFields([
    { type: FIELDS.CHANNEL, value: '#test' },
    { type: FIELDS.CHANNEL, value: '#other' },
    { type: FIELDS.STATE, value: 'active' },
    { type: FIELDS.ORIGIN_SERVER_ID, value: 'iris-01' },
    { type: FIELDS.REVISION, value: '1' }
]);

assert.throws(
    () => decodeChannelState(duplicatePayload),
    /duplicate field/
);

console.log('[PASS] Duplicate CHANNEL rejected');

const missingOriginPayload = encodeFields([
    { type: FIELDS.CHANNEL, value: '#test' },
    { type: FIELDS.STATE, value: 'active' },
    { type: FIELDS.REVISION, value: '1' }
]);

assert.throws(
    () => decodeChannelState(missingOriginPayload),
    /missing originServerId/
);

console.log('[PASS] Missing originServerId rejected');

const missingRevisionPayload = encodeFields([
    { type: FIELDS.CHANNEL, value: '#test' },
    { type: FIELDS.STATE, value: 'active' },
    { type: FIELDS.ORIGIN_SERVER_ID, value: 'iris-01' }
]);

assert.throws(
    () => decodeChannelState(missingRevisionPayload),
    /missing or invalid revision/
);

console.log('[PASS] Missing revision rejected');

console.log('[IRIS TEST] CHANNEL_STATE TEST 3: ALL PASS');
