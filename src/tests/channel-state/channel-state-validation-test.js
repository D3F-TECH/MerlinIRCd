
const assert = require('assert');

const {
    encodeFields
} = require('../../s2s/protocol/tlv/tlv');

const {
    FIELDS,
    MEMBER_FIELDS,
    decodeChannelState
} = require('../../s2s/messages/channel-state');

function createBaseFields() {
    return [
        { type: FIELDS.CHANNEL, value: '#test' },
        { type: FIELDS.STATE, value: 'active' },
        { type: FIELDS.ORIGIN_SERVER_ID, value: 'iris-01' },
        { type: FIELDS.REVISION, value: 1 }
    ];
}

function createPayload(fields) {
    return encodeFields(
        fields.map(field => ({
            ...field,
            value: typeof field.value === 'number'
                ? String(field.value)
                : field.value
        }))
    );
}

// 1. Normaali CHANNEL_STATE
const validPayload = createPayload(createBaseFields());
const decoded = decodeChannelState(validPayload);

assert.strictEqual(decoded.channel, '#test');
assert.strictEqual(decoded.state, 'active');
assert.strictEqual(decoded.originServerId, 'iris-01');
assert.strictEqual(decoded.revision, 1);

console.log('[PASS] Normal CHANNEL_STATE accepted');

// 2. Duplikaattinen CHANNEL
assert.throws(
    () => decodeChannelState(createPayload([
        ...createBaseFields(),
        { type: FIELDS.CHANNEL, value: '#other' }
    ])),
    /duplicate field/
);

console.log('[PASS] Duplicate CHANNEL rejected');

// 3. Puuttuvat MEMBER-kentät
const missingMemberCases = [
    {
        name: 'clientId',
        fields: [
            { type: MEMBER_FIELDS.NICK, value: 'Tester' },
            { type: MEMBER_FIELDS.SERVER_ID, value: 'iris-01' }
        ]
    },
    {
        name: 'nick',
        fields: [
            { type: MEMBER_FIELDS.CLIENT_ID, value: 'client-123' },
            { type: MEMBER_FIELDS.SERVER_ID, value: 'iris-01' }
        ]
    },
    {
        name: 'serverId',
        fields: [
            { type: MEMBER_FIELDS.CLIENT_ID, value: 'client-123' },
            { type: MEMBER_FIELDS.NICK, value: 'Tester' }
        ]
    }
];

for (const testCase of missingMemberCases) {
    const memberPayload = encodeFields(testCase.fields);

    assert.throws(
        () => decodeChannelState(createPayload([
            ...createBaseFields(),
            { type: FIELDS.MEMBER, value: memberPayload }
        ])),
        /missing fields/
    );

    console.log(`[PASS] MEMBER missing ${testCase.name} rejected`);
}

// 4. Duplikaattinen MEMBER-kenttä
const duplicateMemberPayload = encodeFields([
    { type: MEMBER_FIELDS.CLIENT_ID, value: 'client-123' },
    { type: MEMBER_FIELDS.CLIENT_ID, value: 'client-456' },
    { type: MEMBER_FIELDS.NICK, value: 'Tester' },
    { type: MEMBER_FIELDS.SERVER_ID, value: 'iris-01' }
]);

assert.throws(
    () => decodeChannelState(createPayload([
        ...createBaseFields(),
        { type: FIELDS.MEMBER, value: duplicateMemberPayload }
    ])),
    /duplicate member field/
);

console.log('[PASS] Duplicate MEMBER CLIENT_ID rejected');

// 5. Tyhjä CHANNEL
assert.throws(
    () => decodeChannelState(createPayload([
        { type: FIELDS.CHANNEL, value: '' },
        ...createBaseFields().slice(1)
    ])),
    /missing channel/
);

console.log('[PASS] Empty CHANNEL rejected');

// 6. Tyhjä STATE
assert.throws(
    () => decodeChannelState(createPayload([
        { type: FIELDS.CHANNEL, value: '#test' },
        { type: FIELDS.STATE, value: '' },
        ...createBaseFields().slice(2)
    ])),
    /missing state/
);

console.log('[PASS] Empty STATE rejected');

// 7. Tyhjä SERVER_ID
assert.throws(
    () => decodeChannelState(createPayload([
        ...createBaseFields(),
        { type: FIELDS.SERVER_ID, value: '' }
    ])),
    /empty server ID/
);

console.log('[PASS] Empty SERVER_ID rejected');

// 8. Duplikaattinen SERVER_ID
assert.throws(
    () => decodeChannelState(createPayload([
        ...createBaseFields(),
        { type: FIELDS.SERVER_ID, value: 'iris-01' },
        { type: FIELDS.SERVER_ID, value: 'iris-01' }
    ])),
    /duplicate server ID/
);

console.log('[PASS] Duplicate SERVER_ID rejected');
// 9. MEMBER-palvelin puuttuu SERVER_ID-listasta
const memberPayload = encodeFields([
    { type: MEMBER_FIELDS.CLIENT_ID, value: 'client-123' },
    { type: MEMBER_FIELDS.NICK, value: 'Tester' },
    { type: MEMBER_FIELDS.SERVER_ID, value: 'iris-01' }
]);

assert.throws(
    () => decodeChannelState(createPayload([
        ...createBaseFields(),
        { type: FIELDS.MEMBER, value: memberPayload }
    ])),
    /member server missing from server list/
);

console.log('[PASS] MEMBER server missing from SERVER_ID list rejected');

// 10. MEMBER ei kuulu ilmoittavalle origin-palvelimelle
const foreignMemberPayload = encodeFields([
    { type: MEMBER_FIELDS.CLIENT_ID, value: 'client-123' },
    { type: MEMBER_FIELDS.NICK, value: 'Tester' },
    { type: MEMBER_FIELDS.SERVER_ID, value: 'iris-02' }
]);

assert.throws(
    () => decodeChannelState(createPayload([
        ...createBaseFields(),
        { type: FIELDS.SERVER_ID, value: 'iris-02' },
        { type: FIELDS.MEMBER, value: foreignMemberPayload }
    ])),
    /does not belong to origin server/
);

console.log('[PASS] Foreign origin member rejected');

// 11. Puuttuva origin
assert.throws(
    () => decodeChannelState(encodeFields([
        { type: FIELDS.CHANNEL, value: '#test' },
        { type: FIELDS.STATE, value: 'active' },
        { type: FIELDS.REVISION, value: '1' }
    ])),
    /missing originServerId/
);

console.log('[PASS] Missing originServerId rejected');

// 12. Virheellinen revision
for (const revision of ['0', '-1', '1.5', 'invalid']) {
    assert.throws(
        () => decodeChannelState(encodeFields([
            { type: FIELDS.CHANNEL, value: '#test' },
            { type: FIELDS.STATE, value: 'active' },
            { type: FIELDS.ORIGIN_SERVER_ID, value: 'iris-01' },
            { type: FIELDS.REVISION, value: revision }
        ])),
       /invalid revision/
    );
}

console.log('[PASS] Invalid revisions rejected');

console.log('[IRIS TEST] CHANNEL_STATE VALIDATION: ALL PASS');
