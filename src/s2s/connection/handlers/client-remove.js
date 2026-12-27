'use strict';

const {
    decodeClientRemove,
    encodeClientRemove
} = require('../../messages/client-remove');

const removeEmptyChannel =
    require('../../manager/handlers/remove-empty-channel.js');

module.exports = function handleClientRemove(
    connection,
    frame
) {
    try {
        const removal = decodeClientRemove(frame.payload);

        const manager = connection.manager;
        const networkManager = manager?.networkManager;
        const remoteClients = manager?.remoteClients;
        const remoteServerId = connection.remote?.serverId;

        if (!networkManager || !remoteClients) {
            throw new Error('Client registry is not available');
        }

        if (!remoteServerId) {
            throw new Error('Authenticated peer identity is missing');
        }

        if (removal.senderServerId !== remoteServerId) {
            throw new Error(
                'CLIENT_REMOVE sender does not match authenticated peer'
            );
        }

        // Poistavan vertaispalvelimen pitää olla juuri tämän
        // asiakkaan nykyinen reitti. Tämä estää toista palvelinta
        // poistamasta vieraan palvelimen asiakkaan rekisterimerkintää.
        const routedClient = remoteClients.get(
            removal.serverId,
            removal.clientId
        );

        if (
            !routedClient ||
            routedClient.connection !== connection
        ) {
            console.warn(
                '[IRIS] CLIENT_REMOVE ignored: route mismatch ' +
                `${removal.serverId}:${removal.clientId} ` +
                `peer=${remoteServerId}`
            );

            // Ei vaikutusta paikalliseen tilaan.
            return true;
        }

        const client = networkManager.getClient(
            removal.serverId,
            removal.clientId
        );

        const emptiedChannels = new Set();

        if (client) {
            for (const [channelName, channel] of [
                ...networkManager.channels
            ]) {
                if (!channel.clients.has(client)) {
                    continue;
                }

                networkManager.removeClientFromChannel(
                    channelName,
                    client
                );

                if (channel.clients.size === 0) {
                    emptiedChannels.add(channelName);
                }
            }

            networkManager.removeClient(
                removal.serverId,
                removal.clientId
            );
        }

        remoteClients.remove(
            removal.serverId,
            removal.clientId
        );

        console.log(
            `[IRIS] ← CLIENT_REMOVE ` +
            `${removal.serverId}:${removal.clientId} ` +
            `origin=${removal.serverId} peer=${remoteServerId}`
        );

        // Omistajapalvelin poistaa tyhjentyneen kanavan
        // olemassa olevan CHANNEL_REMOVE-mekanismin kautta.
        for (const channelName of emptiedChannels) {
            removeEmptyChannel(manager, channelName);
        }

        // Välitä poistotapahtuma muille naapureille.
        // Alkuperäinen messageId säilyy, mutta välitön
        // senderServerId vaihtuu tämän palvelimen tunnukseksi.
        for (const nextConnection of manager.connections) {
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
                const sequence = nextConnection.nextSendSequence();

                const nextFrame = encodeClientRemove(
                    {
                        ...removal,
                        senderServerId: manager.serverId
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
                    '[IRIS] CLIENT_REMOVE propagation failed:',
                    error.message
                );
            }
        }

        return true;
    } catch (error) {
        console.error(
            '[IRIS] Invalid CLIENT_REMOVE:',
            error.message
        );

        if (connection?.socket) {
            connection.socket.destroy();
        }

        return false;
    }
};
