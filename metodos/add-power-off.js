// Tarefa 1: adiciona o botão "power off" ao remoto DIY gree via learn.save +
// learningKeyJSON (nunca testado para ADICIONAR num remoto não vazio; num
// remoto vazio dá 40002). Usa ids novos (nunca reutilizar ids de outro botão).
// Pulso em /home/hatch/workspace/positivo/gree-power-off-pulse.hex
// (construído a partir do F22: power1/power2 desligados, checksum recalculado).
// Uso: node add-power-off.js [id]
const fs = require('fs');
const { getSession, api, findRemote } = require('./lib/positivo-client');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

(async () => {
  const pulseHex = fs.readFileSync('/home/hatch/workspace/positivo/gree-power-off-pulse.hex', 'utf8').trim();
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, 'gree');
  const gw = gateway.deviceId;
  const live = await api('tuya.m.infrared.learn.get', { devId: gw, gwId: gw, subDevId: remote.devId, vender: '3' }, sid);
  console.log('botoes atuais:', live.length, '| keyIds:', live.map((k) => k.keyId).join(','));
  const maxId = Math.max(...live.map((k) => k.id));
  const maxFid = Math.max(...live.map((k) => k.keyId));
  const idArg = process.argv[2];
  const id = idArg ? Number(idArg) : Date.now();
  const fid = maxFid + 1;
  const fkey = String(Date.now());
  console.log(`tentando adicionar: id=${id} fid=${fid} fkey=${fkey} fname="power off"`);
  const learningKeyJSON = JSON.stringify({ id, fid, pulse: pulseHex, fname: 'power off', fkey });
  let ok = false, lastErr = '';
  for (const action of ['tuya.m.infrared.learn.save', 'thing.m.infrared.learn.save']) {
    try {
      const res = await api(action, { gwId: gw, learningKeyJSON, subDevId: remote.devId, vender: '3' }, sid, '1.0');
      console.log(action, '-> OK', JSON.stringify(res));
      ok = true; break;
    } catch (e) { console.log(action, '->', e.message); lastErr = e.message; }
  }
  await sleep(500);
  const after = await api('tuya.m.infrared.learn.get', { devId: gw, gwId: gw, subDevId: remote.devId, vender: '3' }, sid);
  console.log('botoes depois:', after.length);
  const novo = after.find((k) => k.keyName.trim() === 'power off');
  console.log('botao "power off" presente:', !!novo, novo ? JSON.stringify({ id: novo.id, keyId: novo.keyId, key: novo.key, pulseChars: (novo.compressPulse || '').length }) : '');
  if (!ok) console.log('FALHOU adicionar. Ultimo erro:', lastErr);
  fs.writeFileSync('/home/hatch/workspace/positivo/gree-apos-power-off.json', JSON.stringify({ total: after.length, botoes: after.map((k) => ({ nome: k.keyName, id: k.id, keyId: k.keyId, key: k.key })) }, null, 2));
})().catch((e) => { console.error('ERRO', e.message); process.exit(1); });
