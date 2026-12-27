'use strict';

module.exports = function removeClientsByConnection(
    manager,
    connection
) {
    for (const client of manager.clients.values()) {
        if (client.connection !== connection) {
            continue;
        }

        // TCP-katkos ei ole asiakkaan QUIT.
        // Säilytä jäsenyydet automaattista palautusta varten.
        client.connection = null;

        console.log(
            `[IRIS] Detached client route ` +
            `${client.nick || '*'} ` +
            `(${client.clientId || client.id || 'unknown'}); ` +
            `membership retained for recovery`
        );
    }

    // Säilytetään vanha palautusarvon sopimus.
    return [];
};