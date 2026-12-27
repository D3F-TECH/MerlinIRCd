'use strict';

// src/s2s/manager/server/registerRemoteServer.js

const { STATES } = require('../../connection/states.js');

function isActiveConnection(connection) {
    return Boolean(
        connection &&
        connection.state === STATES.CONNECTED &&
        connection.socket &&
        !connection.socket.destroyed
    );
}

module.exports = function registerRemoteServer(manager, connection) {
    if (
        !manager?.networkManager ||
        !manager?.networkState ||
        !connection?.remote?.serverId
    ) {
        return false;
    }

    const serverId = connection.remote.serverId;

    if (serverId === manager.serverId) {
        return false;
    }

    const existing = manager.networkManager.getServer(serverId);
    const previousState = manager.networkState.getServer(serverId);

    // Kumpikaan rekisteri ei saa sisältää toista aktiivista yhteyttä.
    for (const previous of [
        existing?.connection,
        previousState?.connection
    ]) {
        if (
            previous &&
            previous !== connection &&
            isActiveConnection(previous)
        ) {
            console.error(`[IRIS] Server collision: ${serverId}`);
            return false;
        }
    }

    let server = existing;

    if (!server) {
        server = manager.networkManager.addServer({
            serverId,
            serverName: connection.remote.serverName || serverId,
            role: connection.remote.serverRole || 'server',
            parentServerId: manager.serverId,
            hopCount: 1
        });
    } else {
        server.serverName =
            connection.remote.serverName ||
            server.serverName ||
            serverId;

        server.role =
            connection.remote.serverRole ||
            server.role ||
            'server';

        manager.networkManager.updateTopology(
            serverId,
            manager.serverId,
            1
        );
    }

    manager.networkManager.setConnection(serverId, connection);
    manager.networkManager.setStatus(serverId, 'online');

    manager.networkState.addServer({
        ...previousState,
        serverId,
        serverName: server.serverName,
        role: server.role,
        local: false,
        connection,
        parentServerId: manager.serverId,
        hopCount: 1
    });

    console.log(`[IRIS] Server registered/reconnected: ${serverId}`);

    console.log(`[IRIS] Server registered/reconnected: ${serverId}`);

// Synkronoi jo tunnetut etäpalvelimet uudelle peerille.
// Uusi peer tavoittaa kaikki nämä tämän palvelimen kautta.
for (const knownServer of manager.networkState.values()) {
    if (
        !knownServer.serverId ||
        knownServer.serverId === manager.serverId ||
        knownServer.serverId === serverId ||
        knownServer.local
    ) {
        continue;
    }

    const routeConnection = knownServer.connection;

    if (
        !routeConnection ||
        routeConnection.state !== STATES.CONNECTED ||
        routeConnection.socket.destroyed
    ) {
        continue;
    }

    const sent = connection.sendServer(
        {
            serverId: knownServer.serverId,
            serverName: knownServer.serverName,
            serverRole: knownServer.role || 'server',
            parentServerId: manager.serverId,
            hopCount: 2
        },
        'introduce'
    );

    if (!sent) {
        console.error(
            `[IRIS] Failed to sync known server: ` +
            `${knownServer.serverId} -> ${serverId}`
        );
    } else {
        console.log(
            `[IRIS] Synced known server ${knownServer.serverId} ` +
            `to ${serverId}`
        );
    }
}

manager.propagateServer(
    server,
    connection
);

return true;
};