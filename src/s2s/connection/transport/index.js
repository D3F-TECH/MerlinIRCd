
'use strict';
const crypto = require('crypto');

const {
    encodeQuit
} = require('../../messages/quit.js');

const {
    encodeClientRemove
} = require('../../messages/client-remove.js');
const { STATES } = require('../states.js');

const sendFrame =
    require('./sendFrame.js');

const flushSendQueue =
    require('./flushSendQueue.js');

const handleData =
    require('./handleData.js');

const removeEmptyChannel =
    require('../../manager/handlers/remove-empty-channel.js');


function setupSocket(connection) {
    connection.socket.on('data', chunk => {
        console.log(
            `[IRIS] ← TCP DATA ` +
            `local=${connection.socket.localPort} ` +
            `remote=${connection.socket.remotePort} ` +
            `bytes=${chunk.length} ` +
            `firstByte=0x${chunk[0]?.toString(16)}`
        );

        connection.handleData(chunk);
    });

  connection.socket.on('close', () => {
    if (connection.manager) {
        const manager = connection.manager;
        const networkManager = manager.networkManager;

        // Tallenna poistettavien asiakkaiden identiteetit
        // ennen kuin paikallinen siivous poistaa ne rekisteristä.
        const clients =
            typeof networkManager.getClients === 'function'
                ? networkManager.getClients()
                : [];

        const disconnectedClients = clients
            .filter(client => client.connection === connection)
            .map(client => ({
                serverId: client.serverId,
                clientId: client.clientId || client.id
            }))
            .filter(client => client.serverId && client.clientId);

        // Poista katkenneeseen yhteyteen sidotut asiakkaat
        // ja niiden paikalliset kanavajäsenyydet.
        const emptiedChannels =
            networkManager.removeClientsByConnection(
                connection
            );

        // Siivoa yhteyteen liittyvät rekisterit.
        manager.remoteClients.removeByConnection(
            connection
        );

        manager.unregisterRemoteServer(
            connection
        );

        manager.removeConnection(
            connection
        );

        // Ilmoita muille naapureille katkenneen reitin
        // kautta saavutettujen asiakkaiden poistumisesta.
        for (const client of disconnectedClients) {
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
                    const messageId = crypto.randomBytes(16);
                    const sequence = nextConnection.nextSendSequence();

                    const frame = encodeClientRemove(
                        {
                            ...client,
                            senderServerId: manager.serverId
                        },
                        messageId,
                        sequence
                    );

                    nextConnection.sendTrackedFrame(
                        frame,
                        messageId
                    );

                    console.log(
                        `[IRIS] → CLIENT_REMOVE ` +
                        `${client.serverId}:${client.clientId} ` +
                        `via=${nextConnection.remote.serverId}`
                    );
                } catch (error) {
                    console.error(
                        '[IRIS] CLIENT_REMOVE send failed:',
                        error.message
                    );
                }
            }
        }

        // Omistajapalvelin poistaa tyhjentyneen kanavan.
        for (const channelName of emptiedChannels) {
            removeEmptyChannel(
                manager,
                channelName
            );
        }
    }

    connection.cleanup();

    console.log(
        `[IRIS] Connection closed: ${
            connection.remote.serverId || 'unknown'
        }`
    );
});

    connection.socket.on('error', error => {
        console.error(
            '[IRIS] Socket error:',
            error.message
        );
    });
}


module.exports = {
    setupSocket,
    sendFrame,
    flushSendQueue,
    handleData
};
