// Corrige os botoes com sensor de presenca ligado na copia do Fujitsu quarto,
// usando tuya.m.infrared.learn.save (learningKeyJSON) — um botao por vez.
// A pulse corrigida vem do arquivo fujitsu-quarto-botoes-sensor-off.json
// (byte 14 bit 0 = 0, checksum recalculado). Uso:
//   node fix-copy-sensor.js [limite]   (limite=1 testa so um botao)
const fs = require('fs');
const { getSession, api, findRemote } = require('./lib/positivo-client');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function b64ToHex(b64) { return Buffer.from(b64, 'base64').toString('hex'); }
function norm(s) { return (s || '').trim().toLowerCase(); }
(async () => {
  const remoteName = process.argv[2] || 'fujitsu quarto - copia';
  const limit = parseInt(process.argv[3] || '0', 10);
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, remoteName);
  const gw = gateway.deviceId;
  const live = await api('tuya.m.infrared.learn.get', { devId: gw, gwId: gw, subDevId: remote.devId, vender: '3' }, sid);
  console.log(remoteName, 'tem', live.length, 'botoes');
  const fixed = JSON.parse(fs.readFileSync('/home/hatch/workspace/positivo/fujitsu-quarto-botoes-sensor-off.json', 'utf8'));
  const corr = new Map();
  for (const b of fixed.botoes) if (b.sensorCorrigido) corr.set(norm(b.nome), b64ToHex(b.dps['7']));
  const targets = live.filter(k => corr.has(norm(k.keyName)));
  console.log('botoes com sensor ligado na copia:', targets.length);
  const todo = limit > 0 ? targets.slice(0, limit) : targets;
  let ok = 0, fail = 0;
  for (const k of todo) {
    const learningKeyJSON = JSON.stringify({ id: k.id, fid: k.keyId, pulse: corr.get(norm(k.keyName)), fname: k.keyName, fkey: k.key });
    let done = false;
    for (const action of ['tuya.m.infrared.learn.save', 'thing.m.infrared.learn.save']) {
      try {
        await api(action, { gwId: gw, learningKeyJSON, subDevId: remote.devId, vender: '3' }, sid, '1.0');
        console.log('OK', action.split('.')[1], '-', k.keyName.trim());
        done = true; break;
      } catch (e) { console.log(action, '->', e.message); }
    }
    done ? ok++ : fail++;
    await sleep(300);
  }
  console.log(`corrigidos: ${ok} | falharam: ${fail}`);
})();
