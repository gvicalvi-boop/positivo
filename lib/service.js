const {
  getSession,
  listDevices,
  getGateway,
  listAllRemotes,
  listRemotes,
  getIrButtons,
  sendIrButton,
  getDeviceStatus,
  findRemote,
} = require('./positivo-client');
const { getLocalStatus } = require('./local-device');
const { getCatalog, resolveTvButton, resolveAcAction } = require('./commands');

async function withSession(fn) {
  const sid = await getSession({ quiet: true });
  return fn(sid);
}

async function getDevices() {
  return withSession((sid) => listDevices(sid, { quiet: true }));
}

async function getRemotes() {
  return withSession(async (sid) => {
    const devices = await listDevices(sid, { quiet: true });
    const grouped = await listAllRemotes(sid, devices);
    if (!grouped.length) throw new Error('Gateway não encontrado');
    return {
      gateways: grouped.map(({ gateway, remotes }) => ({
        name: gateway.name,
        deviceId: gateway.deviceId,
        online: gateway.online,
        remotes: remotes.map((r) => ({
          name: r.name || r.devId,
          deviceId: r.devId,
          productId: r.productId,
        })),
      })),
    };
  });
}

async function getButtons(remoteName) {
  return withSession(async (sid) => {
    const { gateway, remote } = await findRemote(sid, remoteName);
    const buttons = await getIrButtons(sid, gateway.deviceId, remote.devId);
    return {
      remote: remote.name || remote.devId,
      buttons: buttons.map((b) => ({ name: b.name, learned: b.learned })),
    };
  });
}

async function sendIr(remoteName, buttonName) {
  return withSession(async (sid) => {
    const { gateway, remote } = await findRemote(sid, remoteName);
    const btn = await sendIrButton(sid, gateway.deviceId, remote.devId, buttonName);
    return {
      remote: remote.name || remote.devId,
      gateway: gateway.name,
      button: btn.name,
      via: 'cloud',
    };
  });
}

async function sendTv(commandId, remoteName = 'TV') {
  const button = resolveTvButton(commandId);
  const result = await sendIr(remoteName, button);
  return { ...result, command: commandId };
}

async function sendAc({ action, mode = 0, temp = 22, fan = 0, remote = 'Ar condicionado' }) {
  const button = resolveAcAction(action, { mode, temp, fan });
  const result = await sendIr(remote, button);
  return { ...result, action, mode, temp, fan, button };
}

async function getStatus(deviceId) {
  return withSession((sid) => getDeviceStatus(sid, deviceId || process.env.DEVICE_ID));
}

module.exports = {
  getCatalog,
  getDevices,
  getRemotes,
  getButtons,
  sendIr,
  sendTv,
  sendAc,
  getStatus,
  getLocalStatus,
};
