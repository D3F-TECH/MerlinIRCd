
// node src/tests/ack/three-server-ack-tcp-integration-test.js
'use strict';

const {
    encodeFrame,
    TYPES
} = require('../../s2s/protocol/frame/frame');

const {
    encodeChannelState
} = require('../../s2s/messages/channel-state');

const assert = require('node:assert/strict');
const net = require('node:net');
const { fork } = require('node:child_process');
const crypto = require('node:crypto');

const NetworkManager =
    require('../../s2s/network-manager/network-manager');

const S2SManager =
    require('../../s2s/manager/manager');

const Channel =
    require('../../channel');

const {
    S2SConnection,
    STATES
} = require('../../s2s/connection/connection');

const {
    TrustRegistry,
    DEFAULT_NETWORK_POLICY,
    DEFAULT_SERVER_POLICY
} = require('../../s2s/security');

const handleClient =
    require('../../s2s/manager/handlers/client');

const SERVERS = [
    {
        serverId: 'iris-01',
        clientId: 'ninni-id',
        nick: 'Ninni',
        secret: 'iris-test-secret-01'
    },
    {
        serverId: 'iris-02',
        clientId: 'niinuska-id',
        nick: 'Niinuska',
        secret: 'iris-test-secret-02'
    },
    {
        serverId: 'iris-03',
        clientId: 'nipukka-id',
        nick: 'Nipukka',
        secret: 'iris-test-secret-03'
    }
];

const CHANNEL_NAME = '#three-server-ack';
const TIMEOUT = 20000;

function log(message) {
    console.log(`[IRIS ACK TEST] ${message}`);
}

function pass(message) {
    console.log(`[PASS] ${message}`);
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function waitUntil(check, description, timeout = TIMEOUT) {
    const started = Date.now();

    while (Date.now() - started < timeout) {
        if (await check()) {
            return;
        }

        await sleep(50);
    }

    throw new Error(`Timeout: ${description}`);
}

// ============================================================
// WORKER PROCESS
// ============================================================

async function runWorker() {
    const connectionHistory = new Map();
    const serverId = process.argv[3];

    const definition = SERVERS.find(
        server => server.serverId === serverId
    );

    if (!definition) {
        throw new Error(`Unknown worker: ${serverId}`);
    }

    const networkManager = new NetworkManager();
    const trustRegistry = new TrustRegistry();

    // --------------------------------------------------------
    // TRUST REGISTRY
    // --------------------------------------------------------

    for (const server of SERVERS) {
        if (server.serverId === serverId) {
            continue;
        }

        trustRegistry.addServer({
            serverId: server.serverId,
            secret: server.secret,
            permissions: {
                connect: true,
                introduce: true,
                route: true,
                sync: true
            }
        });
    }

    for (const server of SERVERS) {
        if (server.serverId === serverId) {
            continue;
        }

        const trusted = trustRegistry.getServer(server.serverId);

        if (!trusted || trusted.secret !== server.secret) {
            throw new Error(
                `TrustRegistry validation failed: ${serverId} -> ${server.serverId}`
            );
        }

        console.log(
            `[AUTH CHECK] ${serverId} trusts ${server.serverId}: true`
        );
    }

    // --------------------------------------------------------
    // LOCAL CLIENT AND CHANNEL
    // --------------------------------------------------------

    const localClient = {
        id: definition.clientId,
        nick: definition.nick,
        user: definition.nick.toLowerCase(),
        host: 'localhost',
        serverId,
        channels: new Set(),
        send() {}
    };

    const localClients = new Map([
        [localClient.id, localClient]
    ]);

    const channel = new Channel(CHANNEL_NAME, serverId);
    channel.addClient(localClient);

    // --------------------------------------------------------
    // S2S MANAGER
    // --------------------------------------------------------

    const manager = new S2SManager({
        serverId,
        serverName: `${serverId}.local`,
        networkManager,

        getLocalClientByNick: nick =>
            [...localClients.values()].find(
                client => client.nick === nick
            ) || null,

        getLocalClientById: id =>
            localClients.get(id) || null,

        getLocalChannels: () => [channel],

        trustRegistry,
        networkPolicy: DEFAULT_NETWORK_POLICY,
        serverPolicy: DEFAULT_SERVER_POLICY
    });

    const connectionOptions = {
        serverId,
        serverName: `${serverId}.local`,
        serverVersion: 'IRIS-ACK-TEST',
        serverRole: 'hub',

        capabilities: [
            'message-id',
            'multiserver',
            'channel-sync'
        ],

        pendingAckTimeout: 5000,
        authToken: definition.secret,
        manager,
        networkManager,
        trustRegistry,
        networkPolicy: manager.networkPolicy,
        serverPolicy: manager.serverPolicy
    };

    // --------------------------------------------------------
    // LOCAL CLIENT REGISTRATION
    // --------------------------------------------------------

    handleClient(manager, localClient);

    const localEntry = networkManager.getClient(
        serverId,
        localClient.id
    );

    if (!localEntry) {
        throw new Error('Local client registration failed');
    }

    networkManager.addClientToChannel(
        CHANNEL_NAME,
        localEntry
    );

    // --------------------------------------------------------
    // CONNECTION MONITORING
    // --------------------------------------------------------

    function monitorConnection(connection) {
        const socket = connection.socket;
        const originalSocketDestroy = socket.destroy.bind(socket);

        connection.dropNextAckResponses = 0;
        connection.droppedAckCount = 0;
        connection.dropAckResponses = false;

        const originalSendAck =
            connection.sendAck.bind(connection);

        connection.sendAck = acknowledgedMessageId => {
            if (connection.dropNextAckResponses > 0) {
                connection.dropNextAckResponses--;
                connection.droppedAckCount++;

                console.log(
                    `[ACK TEST] Dropping one ACK from ${serverId} to ` +
                    `${connection.remote?.serverId}`
                );

                return false;
            }

            if (connection.dropAckResponses) {
                console.log(
                    `[ACK TEST] Dropping ACK from ${serverId} to ` +
                    `${connection.remote?.serverId}`
                );

                return false;
            }

            return originalSendAck(acknowledgedMessageId);
        };

        // Tallenna yhteyden tila ennen socketin sulkemista.
        // Historiaa käytetään timeout- ja retry-testien tuloksiin.
        socket.destroy = function (...args) {
            if (connection.remote?.serverId) {
                connectionHistory.set(
                    connection.remote.serverId,
                    {
                        remoteServerId: connection.remote.serverId,
                        state: connection.state,
                        destroyed: true,
                        pendingAckCount: connection.pendingAcks.size,
                        pendingAckTimeout: connection.pendingAckTimeout,
                        ackRetryCount: connection.ackRetryCount || 0,
                        droppedAckCount: connection.droppedAckCount || 0,
                        processedMessageIds: [
                            ...connection.messageIds.keys()
                        ]
                    }
                );
            }

            return originalSocketDestroy(...args);
        };
    }

    // --------------------------------------------------------
    // TCP LISTENER
    // --------------------------------------------------------

    const listener = net.createServer(socket => {
        const connection = new S2SConnection(
            socket,
            connectionOptions
        );

        monitorConnection(connection);

        manager.addConnection(connection);
        connection.start();
    });

    await new Promise((resolve, reject) => {
        listener.once('error', reject);

        listener.listen(0, '127.0.0.1', () => {
            listener.removeListener('error', reject);
            resolve();
        });
    });

    const port = listener.address().port;

    // --------------------------------------------------------
    // CONNECTION HELPERS
    // --------------------------------------------------------

    function findConnection(remoteServerId) {
        return [...manager.connections].find(
            connection =>
                connection.remote.serverId === remoteServerId &&
                connection.state === STATES.CONNECTED &&
                !connection.socket.destroyed
        ) || null;
    }

    async function waitForPeer(remoteServerId) {
        await waitUntil(
            () => Boolean(findConnection(remoteServerId)),
            `${serverId} connected to ${remoteServerId}`
        );
    }

    async function connectTo(remotePort, remoteServerId) {
        const socket = net.createConnection({
            host: '127.0.0.1',
            port: remotePort
        });

        await new Promise((resolve, reject) => {
            socket.once('connect', resolve);
            socket.once('error', reject);
        });

        const connection = new S2SConnection(
            socket,
            connectionOptions
        );

        monitorConnection(connection);

        manager.addConnection(connection);
        connection.start();

        await waitForPeer(remoteServerId);

        return true;
    }

    // --------------------------------------------------------
    // CHANNEL STATE SENDER
    // --------------------------------------------------------

    function sendChannelState(targetServerId = null) {
        networkManager.addClientToChannel(
            CHANNEL_NAME,
            localEntry
        );

        const originMembers = [{
            clientId: definition.clientId,
            nick: definition.nick,
            serverId
        }];

        const state = channel.getState();

        const revision =
            networkManager.nextChannelStateRevision(
                CHANNEL_NAME,
                serverId
            );

        const sentMessageIds = [];

        for (const connection of manager.connections) {
            if (
                targetServerId &&
                connection.remote.serverId !== targetServerId
            ) {
                continue;
            }

            if (
                connection.state !== STATES.CONNECTED ||
                connection.socket.destroyed
            ) {
                continue;
            }

            const messageId = crypto.randomBytes(16);
            const sequence = connection.nextSendSequence();

            const frame = encodeChannelState(
                {
                    channel: CHANNEL_NAME,
                    topic: channel.getTopic(),
                    state,
                    ownerServerId: 'iris-01',

                    originServerId: serverId,
                    revision,

                    servers: [serverId],
                    members: originMembers
                },
                messageId,
                sequence
            );

            const sent = connection.sendTrackedFrame(
                frame,
                messageId
            );

            if (sent) {
                sentMessageIds.push(
                    messageId.toString('hex')
                );
            }
        }

        return sentMessageIds;
    }

    // --------------------------------------------------------
    // SNAPSHOT
    // --------------------------------------------------------

    function snapshot() {
        const remoteChannel =
            networkManager.getChannel(CHANNEL_NAME);

        const activeConnections = [...manager.connections].map(
            connection => ({
                remoteServerId: connection.remote.serverId,
                state: connection.state,
                destroyed: connection.socket.destroyed,
                pendingAckCount: connection.pendingAcks.size,
                pendingAckTimeout: connection.pendingAckTimeout,
                ackRetryCount: connection.ackRetryCount || 0,
                droppedAckCount: connection.droppedAckCount || 0,
                processedMessageIds: [
                    ...connection.messageIds.keys()
                ]
            })
        );

        const historicalConnections = [
            ...connectionHistory.values()
        ].filter(history =>
            !activeConnections.some(connection =>
                connection.remoteServerId === history.remoteServerId
            )
        );

        return {
            serverId,

            connectedPeers: activeConnections
                .filter(connection =>
                    connection.state === STATES.CONNECTED &&
                    !connection.destroyed
                )
                .map(connection => connection.remoteServerId),

            connectionStates: [
                ...activeConnections,
                ...historicalConnections
            ],

            members: remoteChannel
                ? [...remoteChannel.clients].map(client => ({
                    clientId: client.clientId,
                    serverId: client.serverId,
                    nick: client.nick
                }))
                : []
        };
    }

    // --------------------------------------------------------
    // SHUTDOWN
    // --------------------------------------------------------

    async function stopWorker() {
        for (const connection of manager.connections) {
            try {
                connection.destroy();
            } catch {}
        }

        await new Promise(resolve => {
            if (!listener.listening) {
                resolve();
                return;
            }

            listener.close(() => resolve());
        });

        return true;
    }

    // --------------------------------------------------------
    // READY
    // --------------------------------------------------------

    process.send({
        type: 'ready',
        serverId,
        port
    });

    // --------------------------------------------------------
    // RPC COMMANDS
    // --------------------------------------------------------

    process.on('message', async message => {
        const { id, command } = message;

        try {
            let result;

            switch (command) {
                case 'connect':
                    result = await connectTo(
                        message.port,
                        message.remoteServerId
                    );
                    break;

                case 'wait-peer':
                    await waitForPeer(message.remoteServerId);
                    result = true;
                    break;

                case 'send-state':
                    result = sendChannelState(
                        message.remoteServerId || null
                    );
                    break;

                case 'snapshot':
                    result = snapshot();
                    break;

                case 'drop-acks': {
                    const connection = findConnection(
                        message.remoteServerId
                    );

                    if (!connection) {
                        throw new Error(
                            `No active connection to ${message.remoteServerId}`
                        );
                    }

                    connection.dropAckResponses =
                        message.enabled === true;

                    result = {
                        remoteServerId: message.remoteServerId,
                        enabled: connection.dropAckResponses
                    };

                    break;
                }

                case 'drop-next-ack': {
                    const connection = findConnection(
                        message.remoteServerId
                    );

                    if (!connection) {
                        throw new Error(
                            `No active connection to ${message.remoteServerId}`
                        );
                    }

                    connection.dropNextAckResponses = 1;

                    result = true;
                    break;
                }

                case 'set-pending-ack-timeout': {
                    const connection = findConnection(
                        message.remoteServerId
                    );

                    if (!connection) {
                        throw new Error(
                            `No active connection to ${message.remoteServerId}`
                        );
                    }

                    if (
                        !Number.isInteger(message.timeout) ||
                        message.timeout < 1000
                    ) {
                        throw new Error(
                            'Invalid pending ACK timeout'
                        );
                    }

                    connection.pendingAckTimeout = message.timeout;
                    result = connection.pendingAckTimeout;
                    break;
                }

                case 'send-conflicting-duplicate': {
                    const connection = findConnection(
                        message.remoteServerId
                    );

                    if (!connection) {
                        throw new Error(
                            `No active connection to ${message.remoteServerId}`
                        );
                    }

                    if (
                        typeof message.messageId !== 'string' ||
                        !/^[0-9a-f]{32}$/i.test(message.messageId)
                    ) {
                        throw new Error('Invalid message ID');
                    }

                    const frame = encodeFrame({
                        version: 1,
                        type: TYPES.CHANNEL_STATE,
                        flags: 0,
                        sequence: connection.nextSendSequence(),
                        messageId: Buffer.from(
                            message.messageId,
                            'hex'
                        ),
                        payload: Buffer.from(
                            'IRIS_TEST_TAMPERED_DUPLICATE',
                            'utf8'
                        )
                    });

                    result = connection.sendFrame(frame, 'sync');

                    if (!result) {
                        throw new Error(
                            'Conflicting duplicate frame was not sent'
                        );
                    }

                    break;
                }

                case 'stop':
                    result = await stopWorker();

                    process.send({
                        id,
                        ok: true,
                        result
                    });

                    process.exit(0);
                    return;

                default:
                    throw new Error(
                        `Unknown command: ${command}`
                    );
            }

            process.send({
                id,
                ok: true,
                result
            });
        } catch (error) {
            process.send({
                id,
                ok: false,
                error: error.stack || error.message
            });
        }
    });
}

// ============================================================
// PARENT HELPERS
// ============================================================

let nextRequestId = 0;

function rpc(worker, command, data = {}) {
    const id = ++nextRequestId;

    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            worker.off('message', onMessage);
            reject(
                new Error(`Worker RPC timeout: ${command}`)
            );
        }, TIMEOUT);

        function onMessage(message) {
            if (message.id !== id) {
                return;
            }

            clearTimeout(timer);
            worker.off('message', onMessage);

            if (!message.ok) {
                reject(new Error(message.error));
                return;
            }

            resolve(message.result);
        }

        worker.on('message', onMessage);

        worker.send({
            id,
            command,
            ...data
        });
    });
}

async function waitForConnectionClosed(
    worker,
    remoteServerId,
    timeout = TIMEOUT
) {
    const started = Date.now();

    while (Date.now() - started < timeout) {
        const state = await rpc(worker, 'snapshot');

        const connections = state.connectionStates.filter(
            item => item.remoteServerId === remoteServerId
        );

        const hasActiveConnection = connections.some(
            connection =>
                !connection.destroyed &&
                connection.state === STATES.CONNECTED
        );

        const hasClosedRecord = connections.some(
            connection =>
                connection.destroyed ||
                connection.state !== STATES.CONNECTED
        );

        if (!hasActiveConnection && hasClosedRecord) {
            return;
        }

        await sleep(100);
    }

    throw new Error(
        `Connection to ${remoteServerId} was not closed`
    );
}

async function waitForPendingAcksToClear(
    worker,
    remoteServerId,
    timeout = TIMEOUT
) {
    const started = Date.now();

    while (Date.now() - started < timeout) {
        const state = await rpc(worker, 'snapshot');

        const connection = state.connectionStates.find(
            item =>
                item.remoteServerId === remoteServerId &&
                !item.destroyed &&
                item.state === STATES.CONNECTED
        );

        if (
            connection &&
            connection.pendingAckCount === 0
        ) {
            return connection;
        }

        await sleep(100);
    }

    throw new Error(
        `Pending ACK entries did not clear for ${remoteServerId}`
    );
}

function waitWorkerReady(worker) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            reject(new Error('Worker startup timeout'));
        }, TIMEOUT);

        function onMessage(message) {
            if (message.type !== 'ready') {
                return;
            }

            clearTimeout(timer);
            worker.off('message', onMessage);
            resolve(message);
        }

        worker.on('message', onMessage);

        worker.once('exit', code => {
            clearTimeout(timer);
            reject(
                new Error(`Worker exited during startup: ${code}`)
            );
        });
    });
}

// ============================================================
// PARENT TEST
// ============================================================

async function runParentTest() {
    log('THREE SERVER ACK TCP INTEGRATION');

    const workers = new Map();
    const ports = new Map();

    try {
        // ====================================================
        // START THREE INDEPENDENT SERVER PROCESSES
        // ====================================================

        for (const server of SERVERS) {
            const worker = fork(
                __filename,
                ['--worker', server.serverId],
                {
                    stdio: [
                        'ignore',
                        'inherit',
                        'inherit',
                        'ipc'
                    ]
                }
            );

            workers.set(server.serverId, worker);

            const ready = await waitWorkerReady(worker);
            ports.set(server.serverId, ready.port);

            pass(`${server.serverId} process started`);
        }

        // ====================================================
        // ESTABLISH TCP TOPOLOGY
        // iris-01 <-> iris-02 <-> iris-03
        // ====================================================

        await rpc(
            workers.get('iris-01'),
            'connect',
            {
                port: ports.get('iris-02'),
                remoteServerId: 'iris-02'
            }
        );

        await rpc(
            workers.get('iris-02'),
            'wait-peer',
            {
                remoteServerId: 'iris-01'
            }
        );

        pass('TCP iris-01 <-> iris-02 established');

        await rpc(
            workers.get('iris-02'),
            'connect',
            {
                port: ports.get('iris-03'),
                remoteServerId: 'iris-03'
            }
        );

        await rpc(
            workers.get('iris-03'),
            'wait-peer',
            {
                remoteServerId: 'iris-02'
            }
        );

        pass('TCP iris-02 <-> iris-03 established');

        await sleep(500);

        // ====================================================
        // INITIAL CHANNEL STATE
        // ====================================================

        for (const server of SERVERS) {
            await rpc(
                workers.get(server.serverId),
                'send-state'
            );
        }

        await waitUntil(async () => {
            const snapshots = await Promise.all(
                [...workers.values()].map(worker =>
                    rpc(worker, 'snapshot')
                )
            );

            return snapshots.every(snapshot =>
                snapshot.members.length === 3
            );
        }, 'initial channel state synchronized');

        pass('Initial channel state synchronized');

        // ====================================================
        // TEST 1: SINGLE ACK LOSS + AUTOMATIC RETRY
        // ====================================================

        log('TEST 1: ACK RETRY AND DEDUPLICATION');

        // Pudotetaan yksi ACK iris-01:stä iris-02:een.
        await rpc(
            workers.get('iris-01'),
            'drop-next-ack',
            {
                remoteServerId: 'iris-02'
            }
        );

        pass('One ACK response scheduled to be dropped');

        // Lähetetään yksi seurattu CHANNEL_STATE.
        const sentIds = await rpc(
            workers.get('iris-02'),
            'send-state',
            {
                remoteServerId: 'iris-01'
            }
        );

        assert.equal(
            sentIds.length,
            1,
            'Exactly one tracked CHANNEL_STATE must be sent'
        );

        const retryMessageId = sentIds[0];

        pass(`Tracked message sent: ${retryMessageId}`);

        // Vastaanottaja käsittelee alkuperäisen viestin.
        await waitUntil(async () => {
            const state = await rpc(
                workers.get('iris-01'),
                'snapshot'
            );

            const connection = state.connectionStates.find(
                item => item.remoteServerId === 'iris-02'
            );

            return Boolean(
                connection &&
                connection.processedMessageIds.includes(
                    retryMessageId
                )
            );
        }, 'original message processed by iris-01');

        // Lähettäjä tekee retryn ja saa ACK:n.
        await waitUntil(async () => {
            const state = await rpc(
                workers.get('iris-02'),
                'snapshot'
            );

            const connection = state.connectionStates.find(
                item =>
                    item.remoteServerId === 'iris-01' &&
                    !item.destroyed
            );

            return Boolean(
                connection &&
                connection.ackRetryCount >= 1 &&
                connection.pendingAckCount === 0
            );
        }, 'retry acknowledged and pending ACK cleared');

        const receiverState = await rpc(
            workers.get('iris-01'),
            'snapshot'
        );

        const receiverConnection =
            receiverState.connectionStates.find(
                item => item.remoteServerId === 'iris-02'
            );

        assert.equal(
            receiverConnection.droppedAckCount,
            1,
            'Exactly one ACK response must have been dropped'
        );

        assert.ok(
            receiverConnection.processedMessageIds.includes(
                retryMessageId
            ),
            'Receiver must retain the original message ID'
        );

        const senderState = await rpc(
            workers.get('iris-02'),
            'snapshot'
        );

        const senderConnection =
            senderState.connectionStates.find(
                item =>
                    item.remoteServerId === 'iris-01' &&
                    !item.destroyed
            );

        assert.equal(
            senderConnection.pendingAckCount,
            0,
            'Pending ACK must be cleared after retry ACK'
        );

        assert.ok(
            senderConnection.ackRetryCount >= 1,
            'At least one automatic retry must have occurred'
        );

        assert.ok(
            senderState.connectedPeers.includes('iris-01'),
            'Sender connection must remain active'
        );

        assert.ok(
            receiverState.connectedPeers.includes('iris-02'),
            'Receiver connection must remain active'
        );

        pass('First ACK was dropped');
        pass('Automatic retry was transmitted');
        pass('Duplicate message was recognized by message ID');
        pass('Retry was acknowledged');
        pass('Pending ACK cleared');
        pass('Both TCP connections remained active');

        // Varmistetaan, ettei edellisestä testistä jää pending-viestejä.
        await waitForPendingAcksToClear(
            workers.get('iris-02'),
            'iris-01'
        );

        // ====================================================
        // TEST 2: ACK TIMEOUT + TCP RECONNECT
        // ====================================================

        log('TEST 2: ACK TIMEOUT AND TCP RECONNECT');

        await rpc(
            workers.get('iris-01'),
            'drop-acks',
            {
                remoteServerId: 'iris-02',
                enabled: true
            }
        );

        pass('ACK responses disabled on iris-01');

        const timeoutMessageIds = await rpc(
            workers.get('iris-02'),
            'send-state',
            {
                remoteServerId: 'iris-01'
            }
        );

        assert.equal(
            timeoutMessageIds.length,
            1,
            'Exactly one tracked frame must be sent for timeout test'
        );

        pass('CHANNEL_STATE sent with ACK suppression enabled');

        // Varmistetaan, että lähettäjällä on pending ACK.
        await waitUntil(async () => {
            const state = await rpc(
                workers.get('iris-02'),
                'snapshot'
            );

            const connection = state.connectionStates.find(
                item =>
                    item.remoteServerId === 'iris-01' &&
                    !item.destroyed
            );

            return Boolean(
                connection &&
                connection.pendingAckCount > 0
            );
        }, 'pending ACK registered on iris-02');

        const beforeTimeout = await rpc(
            workers.get('iris-02'),
            'snapshot'
        );

        const pendingConnection =
            beforeTimeout.connectionStates.find(
                item =>
                    item.remoteServerId === 'iris-01' &&
                    !item.destroyed
            );

        assert.ok(
            pendingConnection,
            'iris-02 must have an active connection to iris-01'
        );

        assert.ok(
            pendingConnection.pendingAckCount > 0,
            'iris-02 must have an unacknowledged frame'
        );

        pass(
            `Pending ACK confirmed: ${pendingConnection.pendingAckCount}`
        );

        // Odotetaan tuotannon ACK-timeout-logiikan sulkevan yhteys.
        await waitForConnectionClosed(
            workers.get('iris-02'),
            'iris-01'
        );

        pass('ACK timeout closed iris-02 -> iris-01 connection');

        await waitForConnectionClosed(
            workers.get('iris-01'),
            'iris-02'
        );

        pass('iris-01 observed TCP connection closure');

        // Muodostetaan TCP-yhteys uudelleen.
        await rpc(
            workers.get('iris-01'),
            'connect',
            {
                port: ports.get('iris-02'),
                remoteServerId: 'iris-02'
            }
        );

        await rpc(
            workers.get('iris-02'),
            'wait-peer',
            {
                remoteServerId: 'iris-01'
            }
        );

        pass('TCP connection recovered after ACK timeout');

        // Uusi yhteys alustetaan normaalilla ACK-käyttäytymisellä.
        await rpc(
            workers.get('iris-01'),
            'drop-acks',
            {
                remoteServerId: 'iris-02',
                enabled: false
            }
        );

        pass('ACK responses restored after reconnect');

        // Varmistetaan, että uusi yhteys toimii normaalisti.
        await waitForPendingAcksToClear(
            workers.get('iris-02'),
            'iris-01'
        );

        const recoveryMessageIds = await rpc(
            workers.get('iris-02'),
            'send-state',
            {
                remoteServerId: 'iris-01'
            }
        );

        assert.equal(
            recoveryMessageIds.length,
            1,
            'One recovery CHANNEL_STATE must be sent'
        );

        await waitUntil(async () => {
            const state = await rpc(
                workers.get('iris-02'),
                'snapshot'
            );

            const connection = state.connectionStates.find(
                item =>
                    item.remoteServerId === 'iris-01' &&
                    !item.destroyed
            );

            return Boolean(
                connection &&
                connection.pendingAckCount === 0
            );
        }, 'recovery CHANNEL_STATE acknowledged');

        pass('New TCP connection successfully exchanged ACK');

        log('ACK TIMEOUT RECOVERY: ALL PASS');

        // ====================================================
        // TEST 3: MAXIMUM ACK RETRIES
        // ====================================================

        log('TEST 3: ACK MAXIMUM RETRIES');

        // Tärkeä eristys:
        // kaikki aiemmat tracked-viestit pitää olla kuitattu
        // ennen retry-laskurin vertailuarvon ottamista.
        const idleConnection = await waitForPendingAcksToClear(
            workers.get('iris-02'),
            'iris-01',
            15000
        );

        assert.equal(
            idleConnection.pendingAckCount,
            0,
            'No previous pending ACKs may enter max retry test'
        );

        const beforeMaxRetry = await rpc(
            workers.get('iris-02'),
            'snapshot'
        );

        const previousRetryConnection =
            beforeMaxRetry.connectionStates.find(
                item =>
                    item.remoteServerId === 'iris-01' &&
                    !item.destroyed
            );

        assert.ok(
            previousRetryConnection,
            'Active connection to iris-01 must exist before max retry test'
        );

        assert.equal(
            previousRetryConnection.pendingAckCount,
            0,
            'Connection must be idle before max retry test'
        );

        const previousRetryCount =
            previousRetryConnection.ackRetryCount;

        // Retry-aikataulu: 1 s, 2 s, 4 s.
        // 9 s timeout antaa kolmannelle retrylle aikaa.
        await rpc(
            workers.get('iris-02'),
            'set-pending-ack-timeout',
            {
                remoteServerId: 'iris-01',
                timeout: 9000
            }
        );

        await rpc(
            workers.get('iris-01'),
            'drop-acks',
            {
                remoteServerId: 'iris-02',
                enabled: true
            }
        );

        const maxRetryIds = await rpc(
            workers.get('iris-02'),
            'send-state',
            {
                remoteServerId: 'iris-01'
            }
        );

        assert.equal(
            maxRetryIds.length,
            1,
            'Exactly one tracked frame must be sent'
        );

        pass('One tracked message sent for maximum retry test');

        // Odotetaan ACK-toimituksen epäonnistumista ja yhteyden sulkeutumista.
        await waitForConnectionClosed(
            workers.get('iris-02'),
            'iris-01',
            15000
        );

        const retryLimitState = await rpc(
            workers.get('iris-02'),
            'snapshot'
        );

        const retryLimitConnection =
            retryLimitState.connectionStates.find(
                item => item.remoteServerId === 'iris-01'
            );

        assert.ok(
            retryLimitConnection,
            'Closed connection record must remain available'
        );

        assert.equal(
            retryLimitConnection.ackRetryCount,
            previousRetryCount + 3,
            'Exactly three retries must follow the original transmission'
        );

        assert.equal(
            retryLimitConnection.pendingAckCount,
            0,
            'Pending ACK entries must be cleared after failure'
        );

        assert.ok(
            retryLimitConnection.destroyed ||
            retryLimitConnection.state !== STATES.CONNECTED,
            'Connection must close after ACK delivery timeout'
        );

        pass('Three automatic retries transmitted');
        pass('Four total transmission attempts verified');
        pass('Pending ACK cleared after delivery failure');
        pass('Connection closed after maximum retry window');

        // ====================================================
        // RESTORE TCP CONNECTION
        // ====================================================

        await rpc(
            workers.get('iris-01'),
            'connect',
            {
                port: ports.get('iris-02'),
                remoteServerId: 'iris-02'
            }
        );

        await rpc(
            workers.get('iris-02'),
            'wait-peer',
            {
                remoteServerId: 'iris-01'
            }
        );

        pass('TCP connection recovered after maximum ACK retries');

        // Uusi yhteys käyttää normaalia ACK-käyttäytymistä.
        await rpc(
            workers.get('iris-01'),
            'drop-acks',
            {
                remoteServerId: 'iris-02',
                enabled: false
            }
        );

        await waitForPendingAcksToClear(
            workers.get('iris-02'),
            'iris-01'
        );

        // ====================================================
        // TEST 4: MESSAGE ID FINGERPRINT CONFLICT
        // ====================================================

        log('TEST 4: MESSAGE ID FINGERPRINT CONFLICT');

        // Lähetetään ensin normaali CHANNEL_STATE.
        const conflictIds = await rpc(
            workers.get('iris-02'),
            'send-state',
            {
                remoteServerId: 'iris-01'
            }
        );

        assert.equal(
            conflictIds.length,
            1,
            'Exactly one original message must be sent'
        );

        const conflictMessageId = conflictIds[0];

        // Odotetaan alkuperäisen viestin käsittelyä.
        await waitUntil(async () => {
            const state = await rpc(
                workers.get('iris-01'),
                'snapshot'
            );

            const connection = state.connectionStates.find(
                item => item.remoteServerId === 'iris-02'
            );

            return Boolean(
                connection &&
                connection.processedMessageIds.includes(
                    conflictMessageId
                )
            );
        }, 'original message registered before fingerprint conflict');

        // Odotetaan myös alkuperäisen viestin ACK-kuittausta.
        await waitForPendingAcksToClear(
            workers.get('iris-02'),
            'iris-01'
        );

        pass('Original message processed and acknowledged');

        // Lähetetään sama Message ID eri payloadilla.
        const conflictSent = await rpc(
            workers.get('iris-02'),
            'send-conflicting-duplicate',
            {
                remoteServerId: 'iris-01',
                messageId: conflictMessageId
            }
        );

        assert.equal(
            conflictSent,
            true,
            'Conflicting duplicate must be transmitted'
        );

        pass('Conflicting duplicate transmitted over TCP');

        // Vastaanottajan pitää sulkea yhteys fingerprint-konfliktista.
        await waitForConnectionClosed(
            workers.get('iris-01'),
            'iris-02'
        );

        pass(
            'Receiver closed connection after message ID fingerprint conflict'
        );

        await waitForConnectionClosed(
            workers.get('iris-02'),
            'iris-01'
        );

        pass('Sender observed TCP connection closure');

        log('ACK DELIVERY GUARANTEE TESTS: ALL PASS');
        log('THREE SERVER ACK TCP INTEGRATION: ALL PASS');

    } finally {
        // ----------------------------------------------------
        // CLEANUP
        // ----------------------------------------------------

        for (const worker of workers.values()) {
            if (worker.exitCode !== null) {
                continue;
            }

            try {
                await rpc(worker, 'stop');
            } catch {
                worker.kill('SIGTERM');
            }
        }
    }
}

// ============================================================
// ENTRY POINT
// ============================================================

if (process.argv[2] === '--worker') {
    runWorker().catch(error => {
        console.error(
            '[WORKER FAIL]',
            error.stack || error
        );

        process.exit(1);
    });
} else {
    runParentTest().catch(error => {
        console.error(
            '[FAIL]',
            error.stack || error
        );

        process.exitCode = 1;
    });
}
