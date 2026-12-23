// Captura N apertos seguidos de botão no controle físico (study_key mode),
// decodificando cada frame na hora. Uso: node gree-learn-multi.js [segundos]

require('dotenv').config();
const { getSession, api, sendDps, findRemote } = require('../lib/positivo-client');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const REP = 140;
function decRep(seg) {
  const bits = [];
  for (let i = 0; i < 32; i++) bits.push(seg[2 + i * 2 + 1] > 1000 ? 1 : 0);
  for (let i = 0; i < 32; i++) bits.push(seg[74 + i * 2 + 1] > 1000 ? 1 : 0);
  const by = [];
  for (let j = 0; j < 64; j += 8) {
    let v = 0;
    for (let k = 0; k < 8; k++) v |= bits[j + k] << k;
    by.push(v);
  }
  return by;
}
const hex = (b) => b.toString(16).padStart(2, '0');

(async () => {
  const secs = Number(process.argv[2] || 120);
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, 'Gree especiais');
  const params = { devId: gateway.deviceId, gwId: gateway.deviceId, subDevId: remote.devId, vender: '3' };
  const before = await api('tuya.m.infrared.learn.get', params, sid);
  const seen = new Set(before.map((k) => k.id));
  console.log(`remoto "${remote.name.trim()}" via ${gateway.name} | ${before.length} chaves`);

  await sendDps(sid, remote.devId, gateway.deviceId, { 1: 'study_key' });
  console.log(`MODO APRENDIZADO ATIVO por ${secs}s — aponte o controle físico pro GATEWAY e aperte SLEEP várias vezes`);

  const t0 = Date.now();
  while (Date.now() - t0 < secs * 1000) {
    const keys = await api('tuya.m.infrared.learn.get', params, sid).catch(() => null);
    if (keys) {
      for (const k of keys) {
        if (seen.has(k.id)) continue;
        seen.add(k.id);
        const buf = Buffer.from(k.compressPulse, 'hex');
        const dur = [];
        for (let i = 0; i + 1 < buf.length; i += 2) dur.push(buf.readUInt16LE(i));
        const reps = Math.floor(dur.length / REP);
        console.log(`\n[${new Date().toLocaleTimeString()}] CAPTURA id=${k.id} keyId=${k.keyId} (${dur.length} durações, ${reps} reps)`);
        for (let r = 0; r < reps; r++) {
          const by = decRep(dur.slice(r * REP, (r + 1) * REP));
          console.log(`  rep${r}: ${by.map(hex).join(' ')}`);
        }
      }
    }
    process.stdout.write('.');
    await sleep(1200);
  }
  console.log('\nfim da janela de captura');
})().catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
