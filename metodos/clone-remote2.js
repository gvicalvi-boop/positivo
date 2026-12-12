// Cria copia real de um remoto DIY aprendido usando o formato achado no APK:
// acao thing.m.infrared.data.bind v1.0 (ou tuya.m.*), postData {gwId, vender:'3',
// productId, irDataJSON: string JSON {brandId:0, brandName:'', cityId:0, devName,
// devTypeId:999, productId, remoteId:ts-segundos, remoteName, spId:0, type:1,
// rid:ts-segundos, keys:[{id, fid, pulse, fname, fkey}]}}.
// Uso: node clone-remote2.js [nome-remoto-origem] [nome-da-copia]
const { getSession, api, findRemote } = require('./lib/positivo-client');
(async () => {
  const srcName = process.argv[2] || 'fujitsu quarto';
  const copyName = process.argv[3] || (srcName + ' - copia');
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, srcName);
  const gw = gateway.deviceId;
  const keys = await api('tuya.m.infrared.learn.get', { devId: gw, gwId: gw, subDevId: remote.devId, vender: '3' }, sid);
  console.log('origem:', srcName, '| botoes:', keys.length, '| gateway:', gateway.name);
  const ts = Math.floor(Date.now() / 1000);
  const irData = {
    brandId: 0, brandName: '', cityId: 0, devName: copyName, devTypeId: 999,
    productId: gateway.productId || 'lwpag3bu0faaowlj',
    remoteId: ts, remoteName: copyName, spId: 0, type: 1, rid: ts,
    keys: keys.map(k => ({ id: k.id, fid: k.keyId, pulse: k.compressPulse, fname: k.keyName, fkey: k.key })),
  };
  const postData = { gwId: gw, vender: '3', productId: irData.productId, irDataJSON: JSON.stringify(irData) };
  for (const action of ['tuya.m.infrared.data.bind', 'thing.m.infrared.data.bind']) {
    try {
      const r = await api(action, postData, sid, '1.0');
      console.log('>>> SUCESSO com', action, JSON.stringify(r));
      break;
    } catch (e) { console.log(action, '->', e.message); }
  }
  // confere se a copia apareceu
  const { listDevices, listAllRemotes } = require('./lib/positivo-client');
  const devices = await listDevices(sid, { quiet: true });
  const all = await listAllRemotes(sid, devices);
  const q = all.find(g => (g.gateway.name || '').toLowerCase().includes('quarto'));
  console.log('remotos no quarto agora:', (q ? q.remotes : []).map(r => r.name).join(' | '));
})();
