const {
    decodeChannelState,
    encodeChannelState
} = require('../../messages/channel-state');

module.exports = function handleChannelState(connection, frame) {
    let channel = null;
    let createdChannel = false;
    let previousState = null;

    const clientChannelSnapshots = new Map();

    try {
        // 1. Decode and validate infrastructure

        const channelState = decodeChannelState(frame.payload);

        if (!connection.manager?.networkManager) {
            throw new Error('Network manager is not available');
        }

        if (!connection.remote?.serverId) {
            throw new Error('Remote server identity is not available');
        }

        const networkManager = connection.manager.networkManager;

        if (
            !channelState ||
            typeof channelState.channel !== 'string' ||
            !channelState.channel
        ) {
            throw new Error('CHANNEL_STATE invalid channel name');
        }

        if (
            typeof channelState.originServerId !== 'string' ||
            !channelState.originServerId
        ) {
            throw new Error('CHANNEL_STATE originServerId is required');
        }

        if (
            !Number.isSafeInteger(channelState.revision) ||
            channelState.revision <= 0
        ) {
            throw new Error('CHANNEL_STATE revision is invalid');
        }

        if (
            !Array.isArray(channelState.members) ||
            !Array.isArray(channelState.servers)
        ) {
            throw new Error(
                'CHANNEL_STATE members and servers must be arrays'
            );
        }

        if (
            channelState.topic !== null &&
            channelState.topic !== undefined &&
            typeof channelState.topic !== 'string'
        ) {
            throw new Error('CHANNEL_STATE invalid topic');
        }

        if (
            channelState.ownerServerId !== null &&
            channelState.ownerServerId !== undefined &&
            typeof channelState.ownerServerId !== 'string'
        ) {
            throw new Error('CHANNEL_STATE invalid ownerServerId');
        }

        // 2. Validate origin route

        const originServerId = channelState.originServerId;
        const remoteServerId = connection.remote.serverId;

        if (originServerId !== remoteServerId) {
            const originServer =
                connection.manager.networkState?.getServer(
                    originServerId
                );

            if (
                !originServer ||
                originServer.parentServerId !== remoteServerId
            ) {
                throw new Error(
                    `CHANNEL_STATE origin route rejected: ${originServerId}`
                );
            }
        }

        // 3. Validate origin-scoped server list

        const incomingServers = new Set();

        for (const serverId of channelState.servers) {
            if (typeof serverId !== 'string' || !serverId) {
                throw new Error('CHANNEL_STATE invalid server entry');
            }

            if (incomingServers.has(serverId)) {
                throw new Error(
                    `CHANNEL_STATE duplicate server: ${serverId}`
                );
            }

            incomingServers.add(serverId);
        }

        // An origin snapshot may only describe its own server.
        if (
            channelState.members.length > 0 &&
            (
                incomingServers.size !== 1 ||
                !incomingServers.has(originServerId)
            )
        ) {
            throw new Error(
                'CHANNEL_STATE servers do not match origin'
            );
        }

        if (
            channelState.members.length === 0 &&
            incomingServers.size !== 0
        ) {
            throw new Error(
                'CHANNEL_STATE empty snapshot must have no servers'
            );
        }

        // 4. Resolve and validate origin members

        const resolvedMembers = new Set();
        const memberIds = new Set();

        for (const member of channelState.members) {
            if (
                !member ||
                typeof member.serverId !== 'string' ||
                !member.serverId ||
                typeof member.clientId !== 'string' ||
                !member.clientId
            ) {
                throw new Error('CHANNEL_STATE invalid member entry');
            }

            if (member.serverId !== originServerId) {
                throw new Error(
                    `CHANNEL_STATE member origin mismatch: ${member.serverId}`
                );
            }

            const memberKey =
                `${member.serverId}:${member.clientId}`;

            if (memberIds.has(memberKey)) {
                throw new Error(
                    `CHANNEL_STATE duplicate member: ${memberKey}`
                );
            }

            memberIds.add(memberKey);

            const client = networkManager.getClient(
                member.serverId,
                member.clientId
            );

            if (!client) {
                throw new Error(
                    `CHANNEL_STATE unknown client ${member.clientId} server=${member.serverId}`
                );
            }

            resolvedMembers.add(client);
        }

        // 5. Validate incoming channel state

        const state = channelState.state;

        if (
            typeof state !== 'string' &&
            (
                typeof state !== 'object' ||
                state === null ||
                Array.isArray(state)
            )
        ) {
            throw new Error('CHANNEL_STATE invalid state');
        }

        const stateObject =
            typeof state === 'object' ? state : null;

        function resolvePrivileges(entries, label) {
            if (entries === undefined) {
                return new Set();
            }

            if (!Array.isArray(entries)) {
                throw new Error(
                    `CHANNEL_STATE ${label} must be an array`
                );
            }

            const resolved = new Set();
            const seen = new Set();

            for (const entry of entries) {
                if (
                    !entry ||
                    typeof entry.serverId !== 'string' ||
                    !entry.serverId ||
                    typeof entry.clientId !== 'string' ||
                    !entry.clientId
                ) {
                    throw new Error(
                        `CHANNEL_STATE invalid ${label} entry`
                    );
                }

                if (entry.serverId !== originServerId) {
                    throw new Error(
                        `CHANNEL_STATE ${label} origin mismatch: ${entry.serverId}`
                    );
                }

                const key =
                    `${entry.serverId}:${entry.clientId}`;

                if (seen.has(key)) {
                    throw new Error(
                        `CHANNEL_STATE duplicate ${label}: ${key}`
                    );
                }

                seen.add(key);

                const client = networkManager.getClient(
                    entry.serverId,
                    entry.clientId
                );

                if (!client || !resolvedMembers.has(client)) {
                    throw new Error(
                        `CHANNEL_STATE ${label} client is not an origin member: ${entry.clientId}`
                    );
                }

                resolved.add(client);
            }

            return resolved;
        }

        const nextOperators = stateObject
            ? resolvePrivileges(stateObject.operators, 'operator')
            : new Set();

        const nextVoiced = stateObject
            ? resolvePrivileges(stateObject.voiced, 'voiced')
            : new Set();

        if (
            stateObject?.modes !== undefined &&
            (
                !Array.isArray(stateObject.modes) ||
                stateObject.modes.some(
                    mode => typeof mode !== 'string'
                )
            )
        ) {
            throw new Error(
                'CHANNEL_STATE modes must be an array of strings'
            );
        }

        if (
            stateObject?.key !== undefined &&
            stateObject.key !== null &&
            typeof stateObject.key !== 'string'
        ) {
            throw new Error('CHANNEL_STATE invalid key');
        }

        if (
            stateObject?.limit !== undefined &&
            stateObject.limit !== null &&
            (
                !Number.isInteger(stateObject.limit) ||
                stateObject.limit <= 0
            )
        ) {
            throw new Error('CHANNEL_STATE invalid limit');
        }

        // 6. Resolve or create channel

        channel = networkManager.getChannel(channelState.channel);

        if (!channel) {
            channel = networkManager.addChannel({
                name: channelState.channel,
                topic: channelState.topic,
                ownerServerId: channelState.ownerServerId
            });

            createdChannel = true;
        }

        if (
            !channel ||
            !(channel.clients instanceof Set) ||
            !(channel.servers instanceof Set)
        ) {
            throw new Error(
                'CHANNEL_STATE invalid local channel structure'
            );
        }

        // 7. Check revision before changing channel metadata

        const currentRevision =
            networkManager.getChannelStateRevision(
                channelState.channel,
                originServerId
            );

        if (channelState.revision <= currentRevision) {
            console.log(
                `[IRIS] CHANNEL_STATE STALE ` +
                `${channelState.channel} ` +
                `origin=${originServerId} ` +
                `revision=${channelState.revision} ` +
                `current=${currentRevision}`
            );

            if (createdChannel) {
                networkManager.channels.delete(channel.name);
            }

            return true;
        }

        // 8. Snapshot complete channel state for rollback

        previousState = {
            topic: channel.topic,
            ownerServerId: channel.ownerServerId,
            state: channel.state,
            modes: channel.modes,
            key: channel.key,
            limit: channel.limit,
            clients: new Set(channel.clients),
            servers: new Set(channel.servers),
            operators: new Set(channel.operators || []),
            voiced: new Set(channel.voiced || [])
        };

        const affectedClients = new Set([
            ...channel.clients,
            ...resolvedMembers
        ]);

        for (const client of affectedClients) {
            if (client.channels instanceof Set) {
                clientChannelSnapshots.set(
                    client,
                    new Set(client.channels)
                );
            }
        }

        // 9. Prepare metadata

        const nextModes = stateObject?.modes !== undefined
            ? new Set(stateObject.modes)
            : new Set(channel.modes || []);

        const nextTopic =
            channelState.topic !== null &&
            channelState.topic !== undefined
                ? channelState.topic
                : channel.topic;

        const nextOwnerServerId =
            channelState.ownerServerId ??
            channel.ownerServerId ??
            null;

        const nextChannelState =
            stateObject?.state ||
            (typeof state === 'string' ? state : channel.state) ||
            'active';

        const nextKey =
            stateObject?.key !== undefined
                ? stateObject.key
                : channel.key ?? null;

        const nextLimit =
            stateObject?.limit !== undefined
                ? stateObject.limit
                : channel.limit ?? null;

        // 10. Prepare origin-scoped propagation payload

        const members = [...resolvedMembers].map(client => {
            const clientId = client.clientId || client.id;

            if (
                !clientId ||
                !client.serverId ||
                !client.nick
            ) {
                throw new Error(
                    'CHANNEL_STATE cannot serialize client identity'
                );
            }

            return {
                clientId,
                nick: client.nick,
                serverId: client.serverId
            };
        });

        const servers = members.length
            ? [originServerId]
            : [];

        const operators = [...nextOperators].map(client => ({
            clientId: client.clientId || client.id,
            serverId: client.serverId
        }));

        const voiced = [...nextVoiced].map(client => ({
            clientId: client.clientId || client.id,
            serverId: client.serverId
        }));

        const propagatedState = {
            ...(stateObject || {}),
            operators,
            voiced
        };

        // 11. Apply channel metadata

        channel.operators = nextOperators;
        channel.voiced = nextVoiced;
        channel.topic = nextTopic;
        channel.ownerServerId = nextOwnerServerId;
        channel.state = nextChannelState;
        channel.modes = nextModes;
        channel.key = nextKey;
        channel.limit = nextLimit;

        // 12. Commit origin-specific membership snapshot.
        // NetworkManager handles its own membership/revision rollback
        // if updateChannelState() fails.

        const applied =
            networkManager.applyChannelMembershipSnapshot(
                channelState.channel,
                originServerId,
                channelState.revision,
                resolvedMembers
            );

        if (!applied) {
            throw new Error(
                'CHANNEL_STATE revision changed during application'
            );
        }

        console.log(
            `[IRIS] ← CHANNEL_STATE APPLIED ` +
            `${channelState.channel} ` +
            `origin=${originServerId} ` +
            `revision=${channelState.revision} ` +
            `members=${members.length} ` +
            `servers=${servers.length}`
        );

        // 13. Propagate the same origin snapshot.
        // Never convert it into an aggregate channel snapshot.

        const peerConnections = connection.manager.connections;

        if (
            peerConnections &&
            typeof peerConnections[Symbol.iterator] === 'function'
        ) {
            for (const nextConnection of peerConnections) {
                if (
                    nextConnection === connection ||
                    nextConnection.state !== 'connected' ||
                    !nextConnection.socket ||
                    nextConnection.socket.destroyed
                ) {
                    continue;
                }

                try {
                    const messageId = frame.messageId;
                    const sequence =
                        nextConnection.nextSendSequence();

                    const nextFrame = encodeChannelState(
                        {
                            channel: channelState.channel,
                            topic: channelState.topic ?? null,
                            state: propagatedState,
                            ownerServerId: channelState.ownerServerId ?? null,
                            originServerId,
                            revision: channelState.revision,
                            servers,
                            members
                        },
                        messageId,
                        sequence
                    );

                    nextConnection.sendTrackedFrame(
                        nextFrame,
                        messageId
                    );
                } catch (error) {
                    console.error(
                        '[IRIS] CHANNEL_STATE propagation failed:',
                        error.message
                    );
                }
            }
        }

        return true;

    } catch (error) {
        // 14. Rollback channel state

        if (createdChannel && channel) {
            const channels =
                connection.manager.networkManager.channels;

            if (channels instanceof Map) {
                channels.delete(channel.name);
            }
        } else if (channel && previousState) {
            channel.topic = previousState.topic;
            channel.ownerServerId = previousState.ownerServerId;
            channel.state = previousState.state;
            channel.modes = previousState.modes;
            channel.key = previousState.key;
            channel.limit = previousState.limit;

            channel.clients = new Set(previousState.clients);
            channel.servers = new Set(previousState.servers);
            channel.operators = new Set(previousState.operators);
            channel.voiced = new Set(previousState.voiced);

            for (const [client, channels] of clientChannelSnapshots) {
                if (client.channels instanceof Set) {
                    client.channels = new Set(channels);
                }
            }
        }

        console.error(
            '[IRIS] Invalid CHANNEL_STATE:',
            error.message
        );

        if (connection?.socket) {
            connection.socket.destroy();
        }

        return false;
    }
};
