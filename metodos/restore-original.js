// Restaura os botoes do "fujitsu quarto" original a partir do backup,
// usando learn.save (learningKeyJSON), um botao por vez, com ids NOVOS.
// Uso: node restore-original.js [limite]  (limite=1 testa so um botao)
const fs = require('fs');
const { getSession, api, findRemote, getIrButtons } = require('./lib/positivo-client');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function b64ToHex(b64) { return Buffer.from(b64, 'base64').toString('hex'); }
(async () => {
  const limit = parseInt(process.argv[2] || '0', 10);
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, 'fujitsu quarto');
  const gw = gateway.deviceId;
  const before = await getIrButtons(sid, gw, remote.devId);
  console.log('botoes no original antes:', before.length);
  const backup = JSON.parse(fs.readFileSync('/home/hatch/workspace/positivo/fujitsu-quarto-botoes-completo.json', 'utf8'));
  const todo = limit > 0 ? backup.botoes.slice(0, limit) : backup.botoes;
  let ok = 0, fail = 0;
  for (let i = 0; i < todo.length; i++) {
    const b = todo[i];
    const ts = String(Date.now() + i);
    const learningKeyJSON = JSON.stringify({
      id: Date.now() + i, fid: i + 1,
      pulse: b64ToHex(b.dps['7']), fname: b.nome, fkey: ts,
    });
    let done = false;
    for (const action of ['tuya.m.infrared.learn.save', 'thing.m.infrared.learn.save']) {
      try {
        await api(action, { gwId: gw, learningKeyJSON, subDevId: remote.devId, vender: '3' }, sid, '1.0');
        done = true; break;
      } catch (e) { console.log(action, '->', e.message); }
    }
    if (done) { ok++; if (limit > 0) console.log('OK -', b.nome.trim()); }
    else { fail++; console.log('FALHOU -', b.nome.trim()); }
    await sleep(300);
  }
  console.log(`restaurados: ${ok} | falharam: ${fail}`);
  const after = await getIrButtons(sid, gw, remote.devId);
  console.log('botoes no original depois:', after.length);
})();
