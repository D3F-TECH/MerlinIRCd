'use strict';

module.exports = function removeClientsByConnection(
    manager,
    connection
) {
    const emptiedChannels = new Set();

    for (const client of [...manager.clients.values()]) {
        if (client.connection !== connection) {
            continue;
        }

        // Poista ensin asiakkaan jäsenyydet kaikista kanavista.
        for (const [channelName, channel] of [...manager.channels]) {
            if (!channel.clients.has(client)) {
                continue;
            }

            manager.removeClientFromChannel(
                channelName,
                client
            );

            if (channel.clients.size === 0) {
                emptiedChannels.add(channelName);
            }
        }

        // Poista katkenneen yhteyden asiakas myös
        // NetworkManagerin asiakasrekisteristä.
        manager.removeClient(
            client.serverId,
            client.clientId
        );

        console.log(
            `[IRIS] Removed disconnected client ` +
            `${client.nick || '*'} ` +
            `(${client.serverId}:${client.clientId})`
        );
    }

    return [...emptiedChannels];
};
