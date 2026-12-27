module.exports = function removeClient(
    networkManager,
    channelName,
    client
) {
    const channel =
        networkManager.channels.get(channelName);

    if (!channel || !client) {
        return false;
    }

    const clientId = client.clientId || client.id;

    if (!client.serverId || !clientId) {
        return false;
    }

    const channelClient = [...channel.clients].find(
        member =>
            member.serverId === client.serverId &&
            (member.clientId || member.id) === clientId
    );

    if (!channelClient) {
        return false;
    }

    const removed = channel.removeClient(channelClient);

    if (!removed) {
        return false;
    }

    channel.removeOperator(channelClient);
    channel.removeVoice(channelClient);

    networkManager.updateChannelState(channelName);

    return true;
};