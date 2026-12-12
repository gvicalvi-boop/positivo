// Repara botoes corrompidos da copia usando os pulsos corretos do arquivo
// fujitsu-quarto-botoes-sensor-off.json (feito a partir do learn.get fresco,
// sem a perda de zeros iniciais do backup via dps base64).
// Uso: node repair-copy-buttons.js "auto 19,auto 20,..."
const fs = require('fs');
const { getSession, api, findRemote } = require('./lib/positivo-client');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function b64ToHex(b64) { return Buffer.from(b64, 'base64').toString('hex'); }
function norm(s) { return (s || '').trim().toLowerCase(); }
(async () => {
  const names = process.argv[2].split(',').map(norm);
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, 'fujitsu quarto - copia');
  const gw = gateway.deviceId;
  const live = await api('tuya.m.infrared.learn.get', { devId: gw, gwId: gw, subDevId: remote.devId, vender: '3' }, sid);
  const src = JSON.parse(fs.readFileSync('/home/hatch/workspace/positivo/fujitsu-quarto-botoes-sensor-off.json', 'utf8'));
  const good = new Map(src.botoes.map(b => [norm(b.nome), b64ToHex(b.dps['7'])]));
  for (const name of names) {
    const k = live.find(x => norm(x.keyName) === name);
    if (!k) { console.log('nao achei na copia:', name); continue; }
    const pulse = good.get(name);
    if (!pulse) { console.log('sem pulso bom para:', name); continue; }
    const learningKeyJSON = JSON.stringify({ id: k.id, fid: k.keyId, pulse, fname: k.keyName, fkey: k.key });
    let done = false;
    for (const action of ['tuya.m.infrared.learn.save', 'thing.m.infrared.learn.save']) {
      try { await api(action, { gwId: gw, learningKeyJSON, subDevId: remote.devId, vender: '3' }, sid, '1.0'); done = true; break; }
      catch (e) { console.log(action, '->', e.message); }
    }
    console.log(done ? 'OK -' : 'FALHOU -', k.keyName.trim());
    await sleep(300);
  }
})();
