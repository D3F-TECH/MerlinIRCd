// src/s2s/network-manager/network-manager.js


const {
    addServer,
    removeServer,
    getServer,
    getServers,
    setStatus,
    setConnection,
    updateTopology
} = require('./network/index.js');

const {
    addClient,
    removeClient,
    getClient,
    getClients,
    updateClient,
    removeClientsByConnection
} = require('./clients');

const {
    addChannel,
    removeChannel,
    getChannel,
    getChannels,
    addClient: addClientToChannel,
    removeClient: removeClientFromChannel,
    updateState
} = require('./channels');

class NetworkManager {
    constructor() {
        this.servers = new Map();
        this.clients = new Map();
        this.channels = new Map();
        this.channelStateRevisions = new Map();
this.channelMembershipOrigins = new Map();
    }

nextChannelStateRevision(channelName, originServerId) {
    if (
        typeof channelName !== 'string' ||
        !channelName ||
        typeof originServerId !== 'string' ||
        !originServerId
    ) {
        throw new Error('Invalid CHANNEL_STATE revision identity');
    }

    const key = `${channelName}:${originServerId}`;
    const revision = (this.channelStateRevisions.get(key) || 0) + 1;

    if (!Number.isSafeInteger(revision)) {
        throw new Error(`CHANNEL_STATE revision exhausted: ${key}`);
    }

    this.channelStateRevisions.set(key, revision);
    return revision;
}

getChannelStateRevision(channelName, originServerId) {
    const key = `${channelName}:${originServerId}`;
    return this.channelStateRevisions.get(key) || 0;
}

applyChannelMembershipSnapshot(
    channelName,
    originServerId,
    revision,
    members
) {
    if (
        typeof channelName !== 'string' ||
        !channelName ||
        typeof originServerId !== 'string' ||
        !originServerId ||
        !Number.isSafeInteger(revision) ||
        revision <= 0 ||
        !(members instanceof Set)
    ) {
        throw new Error('Invalid CHANNEL_STATE snapshot');
    }

    const key = `${channelName}:${originServerId}`;
    const currentRevision = this.channelStateRevisions.get(key) || 0;

    if (revision <= currentRevision) {
        return false;
    }

    const channel = this.getChannel(channelName);

    if (!channel) {
        throw new Error(`Unknown channel: ${channelName}`);
    }

    // Säilytä vanhat jäsenyydet alkuperäpalvelimittain.
    const previousOrigins =
        this.channelMembershipOrigins.get(channelName);

    const nextOrigins = new Map();

    if (previousOrigins instanceof Map) {
        for (const [serverId, snapshot] of previousOrigins) {
            nextOrigins.set(serverId, {
                revision: snapshot.revision,
                members: new Set(snapshot.members)
            });
        }
    } else {
        // Alusta kartta jo olemassa olevista jäsenistä.
        for (const client of channel.clients) {
            if (!client.serverId) {
                throw new Error(
                    'Cannot initialize CHANNEL_STATE origin without serverId'
                );
            }

            if (!nextOrigins.has(client.serverId)) {
                nextOrigins.set(client.serverId, {
                    revision: 0,
                    members: new Set()
                });
            }

            nextOrigins.get(client.serverId).members.add(client);
        }
    }

    // Snapshot korvaa vain ilmoittavan alkuperän jäsenet.
    nextOrigins.set(originServerId, {
        revision,
        members: new Set(members)
    });

    const nextClients = new Set();

    for (const snapshot of nextOrigins.values()) {
        for (const client of snapshot.members) {
            nextClients.add(client);
        }
    }

    const previousClients = new Set(channel.clients);
    const previousServers = new Set(channel.servers);
    const previousClientChannels = new Map();

    for (const client of new Set([
        ...previousClients,
        ...nextClients
    ])) {
        if (client.channels instanceof Set) {
            previousClientChannels.set(
                client,
                new Set(client.channels)
            );
        }
    }

    const previousRevision = currentRevision;

    try {
        for (const client of previousClients) {
            if (
                !nextClients.has(client) &&
                client.channels instanceof Set
            ) {
                client.channels.delete(channel);
            }
        }

        for (const client of nextClients) {
            if (client.channels instanceof Set) {
                client.channels.add(channel);
            }
        }

        channel.clients = nextClients;

        channel.servers = new Set(
            [...nextClients].map(client => client.serverId)
        );

        this.channelMembershipOrigins.set(
            channelName,
            nextOrigins
        );

        this.channelStateRevisions.set(key, revision);

        this.updateChannelState(channelName);

        return true;
    } catch (error) {
        channel.clients = previousClients;
        channel.servers = previousServers;

        for (const [client, channels] of previousClientChannels) {
            client.channels = new Set(channels);
        }

        if (previousOrigins) {
            this.channelMembershipOrigins.set(
                channelName,
                previousOrigins
            );
        } else {
            this.channelMembershipOrigins.delete(channelName);
        }

        if (previousRevision > 0) {
            this.channelStateRevisions.set(key, previousRevision);
        } else {
            this.channelStateRevisions.delete(key);
        }

        throw error;
    }
}

updateTopology(
    serverId,
    parentServerId,
    hopCount
) {
    return updateTopology(
        this,
        serverId,
        parentServerId,
        hopCount
    );
}

    addServer(server) {
        return addServer(
            this,
            server
        );
    }

    removeServer(serverId) {
        return removeServer(
            this,
            serverId
        );
    }

    getServer(serverId) {
        return getServer(
            this,
            serverId
        );
    }

    getServers() {
        return getServers(this);
    }

    setStatus(serverId, status) {
        return setStatus(
            this,
            serverId,
            status
        );
    }

    setConnection(
        serverId,
        connection
    ) {
        return setConnection(
            this,
            serverId,
            connection
        );
    }

    getStatus(serverId) {
        const server =
            getServer(
                this,
                serverId
            );

        if (!server) {
            return null;
        }

        return server.status;
    }

    /*
     * Remote clients
     */

    addClient(client) {
        return addClient(
            this,
            client
        );
    }

    removeClient(
        serverId,
        clientId
    ) {
        return removeClient(
            this,
            serverId,
            clientId
        );
    }

    getClient(
        serverId,
        clientId
    ) {
        return getClient(
            this,
            serverId,
            clientId
        );
    }

    getClients() {
        return getClients(this);
    }

    updateClient(
        serverId,
        clientId,
        updates
    ) {
        return updateClient(
            this,
            serverId,
            clientId,
            updates
        );
    }

    removeClientsByConnection(
        connection
    ) {
        return removeClientsByConnection(
            this,
            connection
        );
    }

updateChannelState(
    channelName
) {
    return updateState(
        this,
        channelName
    );
}

    /*
     * Remote channels
     */

    addChannel(channel) {
        return addChannel(
            this,
            channel
        );
    }

    removeChannel(name) {
        return removeChannel(
            this,
            name
        );
    }

    getChannel(name) {
        return getChannel(
            this,
            name
        );
    }

    getChannels() {
        return getChannels(this);
    }

    addClientToChannel(
        channelName,
        client
    ) {
        return addClientToChannel(
            this,
            channelName,
            client
        );
    }

    removeClientFromChannel(
        channelName,
        client
    ) {
        return removeClientFromChannel(
            this,
            channelName,
            client
        );
    }
}

module.exports = NetworkManager;