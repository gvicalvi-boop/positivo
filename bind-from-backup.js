// Recria um remoto DIY a partir de um arquivo de backup (ex.: a copia com
// sensor corrigido), usando tuya.m.infrared.data.bind com irDataJSON.
// Uso: node bind-from-backup.js <backup.json> <nome-da-copia>
const fs = require('fs');
const { getSession, api, findRemote } = require('./lib/positivo-client');
function b64ToHex(b64) { return Buffer.from(b64, 'base64').toString('hex'); }
(async () => {
  const backupFile = process.argv[2];
  const copyName = process.argv[3];
  if (!backupFile || !copyName) { console.error('uso: node bind-from-backup.js <backup.json> <nome>'); process.exit(1); }
  const backup = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
  const sid = await getSession({ quiet: true });
  const { listDevices } = require('./lib/positivo-client');
  const devices = await listDevices(sid, { quiet: true });
  const gateway = devices.find(d => (d.name || '').includes('quarto') && d.productId === 'lwpag3bu0faaowlj')
    || devices.find(d => (d.name || '').trim() === backup.gateway.trim());
  if (!gateway) { console.error('gateway do quarto nao encontrado'); process.exit(1); }
  const gw = gateway.deviceId;
  const ts = Math.floor(Date.now() / 1000);
  const irData = {
    brandId: 0, brandName: '', cityId: 0, devName: copyName, devTypeId: 999,
    productId: 'X54enXVZyZCvH0Ar',
    remoteId: ts, remoteName: copyName, spId: 0, type: 1, rid: ts,
    keys: backup.botoes.map((b, i) => ({ id: Date.now() + i, fid: i + 1, pulse: b64ToHex(b.dps['7']), fname: b.nome, fkey: String(Date.now() + i) })),
  };
  console.log(`backup: ${backup.remoto} (${backup.total} botoes) -> criando "${copyName}"`);
  const postData = { gwId: gw, vender: '3', productId: irData.productId, irDataJSON: JSON.stringify(irData) };
  let newDevId = null;
  for (const action of ['tuya.m.infrared.data.bind', 'thing.m.infrared.data.bind']) {
    try { newDevId = await api(action, postData, sid, '1.0'); console.log('copia criada via', action, '->', newDevId); break; }
    catch (e) { console.log(action, '->', e.message); }
  }
  if (!newDevId) { console.error('ERRO: bind falhou'); process.exit(1); }
})();
