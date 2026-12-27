
const assert = require('assert');
const crypto = require('crypto');

const NetworkManager =
    require('../../s2s/network-manager/network-manager');

const NetworkState =
    require('../../s2s/network/state');

const handleChannelState =
    require('../../s2s/connection/handlers/channel-state');

const {
    encodeChannelState
} = require('../../s2s/messages/channel-state');

const {
    HEADER_SIZE
} = require('../../s2s/protocol/frame/frame');

const CHANNEL_NAME = '#three-server-test';

const SERVER_IDS = [
    'iris-01',
    'iris-02',
    'iris-03'
];

function createClient(serverId, clientId, nick) {
    return {
        serverId,
        clientId,
        id: clientId,
        nick,
        user: nick.toLowerCase(),
        host: 'localhost',
        channels: new Set()
    };
}

function sendChannelState(networkManager, remoteServerId, data) {
    const encoded = encodeChannelState(
        data,
        crypto.randomBytes(16)
    );

    const receivingNetworkState =
        new NetworkState(remoteServerId);

    if (data.originServerId !== remoteServerId) {
        receivingNetworkState.addServer({
            serverId: data.originServerId,
            local: false,
            parentServerId: remoteServerId,
            hopCount: 1
        });
    }

    return handleChannelState(
        {
            manager: {
                networkManager,
                networkState: receivingNetworkState
            },
            remote: {
                serverId: remoteServerId
            }
        },
        {
            payload: encoded.subarray(HEADER_SIZE)
        }
    );
}

function createSnapshot(originServerId, revision, client) {
    const members = client
        ? [{
            clientId: client.clientId,
            nick: client.nick,
            serverId: originServerId
        }]
        : [];

    return {
        channel: CHANNEL_NAME,
        topic: 'Three server synchronization test',
        ownerServerId: 'iris-01',
        originServerId,
        revision,
        servers: members.length > 0 ? [originServerId] : [],
        members,
        state: {
            state: 'active',
            modes: [],
            key: null,
            limit: null,
            operators: [],
            voiced: []
        }
    };
}

function assertChannel(networkManager, expectedMembers) {
    const channel = networkManager.getChannel(CHANNEL_NAME);

    assert(channel, 'Kanavan pitää olla olemassa');

    assert.strictEqual(
        channel.clients.size,
        expectedMembers.length,
        'Kanavan jäsenmäärä ei täsmää'
    );

    for (const expected of expectedMembers) {
        const found = [...channel.clients].some(client =>
            client.clientId === expected.clientId &&
            client.serverId === expected.serverId
        );

        assert(
            found,
            `Käyttäjä ${expected.nick} puuttuu palvelimelta ${expected.serverId}`
        );
    }

    assert.deepStrictEqual(
        [...channel.servers].sort(),
        [...SERVER_IDS].sort(),
        'Kaikkien kolmen origin-palvelimen pitää näkyä kanavalla'
    );

    return channel;
}

function runTest() {
    console.log('[IRIS TEST] THREE SERVER CHANNEL STATE');

    const networkManager = new NetworkManager();

    const clients = [
        createClient('iris-01', 'client-ninni', 'Ninni'),
        createClient('iris-02', 'client-niinuska', 'Niinuska'),
        createClient('iris-03', 'client-nipukka', 'Nipukka')
    ];

    const registeredClients = clients.map(client => {
        const registered = networkManager.addClient(client);

        assert(registered, `Rekisteröinti epäonnistui: ${client.nick}`);

        console.log(
            `[PASS] ${registered.nick} registered on ${registered.serverId}`
        );

        return registered;
    });

    for (const client of registeredClients) {
        assert.strictEqual(
            networkManager.getClient(
                client.serverId,
                client.clientId
            ),
            client
        );
    }

    console.log('[PASS] All three remote clients registered');

    const [ninni, niinuska, nipukka] = registeredClients;

    const snapshots = [
        {
            remoteServerId: 'iris-02',
            data: createSnapshot('iris-01', 1, ninni)
        },
        {
            remoteServerId: 'iris-01',
            data: createSnapshot('iris-02', 1, niinuska)
        },
        {
            remoteServerId: 'iris-01',
            data: createSnapshot('iris-03', 1, nipukka)
        }
    ];

    for (const snapshot of snapshots) {
        const result = sendChannelState(
            networkManager,
            snapshot.remoteServerId,
            snapshot.data
        );

        assert.strictEqual(
            result,
            true,
            `CHANNEL_STATE origin=${snapshot.data.originServerId} epäonnistui`
        );

        console.log(
            `[PASS] CHANNEL_STATE received from ${snapshot.data.originServerId}`
        );
    }

    const expectedMembers = [
        ninni,
        niinuska,
        nipukka
    ];

    const channel = assertChannel(
        networkManager,
        expectedMembers
    );

    console.log('[PASS] All three users present');
    console.log('[PASS] All three servers present');

    assert.strictEqual(
        channel.ownerServerId,
        'iris-01'
    );

    console.log('[PASS] Channel ownership preserved');

    assert.strictEqual(
        channel.topic,
        'Three server synchronization test'
    );

    console.log('[PASS] Channel topic preserved');

    // Toista kaikki kolme snapshotia samoilla revisioilla.
    // Samojen revisioiden uudelleenlähetys ei saa monistaa jäseniä.
    for (const snapshot of snapshots) {
        const result = sendChannelState(
            networkManager,
            snapshot.remoteServerId,
            snapshot.data
        );

        assert.strictEqual(result, true);
    }

    assertChannel(
        networkManager,
        expectedMembers
    );

    console.log(
        '[PASS] Repeated CHANNEL_STATE does not duplicate members'
    );

    console.log(
        '[IRIS TEST] THREE SERVER CHANNEL STATE: ALL PASS'
    );
}

try {
    runTest();
} catch (error) {
    console.error('[FAIL]', error.message);
    console.error(error.stack);
    process.exitCode = 1;
}
