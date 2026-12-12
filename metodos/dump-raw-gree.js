// Backup cru (learn.get) do remoto DIY gree, sem passar por parseIrButtons
// (evita perda de zeros à esquerda do base64). Uso:
//   node dump-raw-gree.js
const fs = require('fs');
const { getSession, api, findRemote } = require('./lib/positivo-client');

(async () => {
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, 'gree');
  const gw = gateway.deviceId;
  const live = await api('tuya.m.infrared.learn.get', { devId: gw, gwId: gw, subDevId: remote.devId, vender: '3' }, sid);
  const out = '/home/hatch/workspace/positivo/gree-botoes-completo.json';
  fs.writeFileSync(out, JSON.stringify({
    remoto: remote.name, gateway: gateway.name, gatewayDeviceId: gw,
    remoteId: remote.devId, total: live.length, salvoEm: new Date().toISOString(),
    botoes: live.map(k => ({ nome: k.keyName, id: k.id, keyId: k.keyId, key: k.key, compressPulse: k.compressPulse }))
  }, null, 2));
  console.log('backup salvo:', out, '| total:', live.length);
  for (const k of live) {
    console.log(JSON.stringify({ nome: k.keyName, keyId: k.keyId, pulseChars: (k.compressPulse || '').length }));
  }
})().catch((e) => { console.error('ERRO', e.message); process.exit(1); });
