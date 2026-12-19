
'use strict';

function unregisterRemoteServer(manager, connection) {
    const serverId = connection?.remote?.serverId;

    if (!serverId) {
        return false;
    }

    const networkManager = manager.networkManager;
    const networkState = manager.networkState;

    const server = networkManager.getServer(serverId);
    const stateServer = networkState.getServer(serverId);

    // Vanhan yhteyden sulkeutuminen ei saa poistaa uudempaa yhteyttä.
    if (
        (server?.connection && server.connection !== connection) ||
        (stateServer?.connection && stateServer.connection !== connection)
    ) {
        return false;
    }

    let cleared = false;

    // Tyhjennä kaikki NetworkManager-tietueet,
    // jotka käyttävät sulkeutuvaa yhteyttä.
    for (const entry of networkManager.getServers()) {
        if (entry.connection !== connection) {
            continue;
        }

        networkManager.setConnection(entry.serverId, null);
        networkManager.setStatus(entry.serverId, 'offline');

        cleared = true;
    }

    // Tyhjennä vastaavasti NetworkState-tietueet.
    // Topologiatiedot säilyvät ennallaan.
    for (const entry of networkState.values()) {
        if (entry.connection !== connection) {
            continue;
        }

        networkState.addServer({
            ...entry,
            connection: null
        });

        cleared = true;
    }

    return cleared;
}

module.exports = unregisterRemoteServer;
