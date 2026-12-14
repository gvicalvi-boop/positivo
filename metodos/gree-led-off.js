// Zera o bit de luz (B2 bit5) em todos os botoes do controle gree.
// Patcha o timing do bit direto na captura (preserva os timings originais).
// B2 bit5 = bit 21 do bloco1 -> space na posicao 45 de cada repeticao (140 timings/rep).
// Uso: node metodos/gree-led-off.js [--dry-run]

const { getSession, api, findRemote } = require('../lib/positivo-client');
const { decodePulse } = require('../lib/ir-pulse');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const REP_TIMINGS = 140;
const BIT_SPACE_POS = 45; // bit 21: 2 + 21*2 + 1

(async () => {
  const dryRun = process.argv.includes('--dry-run');
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, 'gree');
  const gw = gateway.deviceId;
  const keys = await api('tuya.m.infrared.learn.get', { devId: gw, gwId: gw, subDevId: remote.devId, vender: '3' }, sid);

  for (const k of keys) {
    const name = (k.keyName || '').trim();
    const dur = decodePulse(k.compressPulse);
    const reps = Math.floor(dur.length / REP_TIMINGS);
    const lit = [];
    for (let r = 0; r < reps; r++) {
      if (dur[r * REP_TIMINGS + BIT_SPACE_POS] > 1000) lit.push(r);
    }
    if (!lit.length) { console.log(`${name.padEnd(14)} | LED ja desligado`); continue; }
    console.log(`${name.padEnd(14)} | LED ligado em ${lit.length}/${reps} reps -> patchando`);
    for (const r of lit) dur[r * REP_TIMINGS + BIT_SPACE_POS] = 560;
    const out = Buffer.alloc(dur.length * 2);
    dur.forEach((d, i) => out.writeUInt16LE(d, i * 2));
    if (dryRun) { console.log('   (dry-run, nao salvo)'); continue; }

    const obj = { id: k.id, fid: k.keyId, pulse: out.toString('hex'), fname: k.keyName, fkey: k.key };
    let ok = false;
    for (const action of ['tuya.m.infrared.learn.save', 'thing.m.infrared.learn.save']) {
      try {
        await api(action, { gwId: gw, learningKeyJSON: JSON.stringify(obj), subDevId: remote.devId, vender: '3' }, sid, { v: '1.0' });
        ok = true; break;
      } catch (e) { console.log('   ', action, '->', e.message.slice(0, 70)); }
    }
    console.log('   ', ok ? 'salvo' : 'FALHOU');
    await sleep(400);
  }
})().catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
