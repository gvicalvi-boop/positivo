// Adiciona o flag "ligar" (byte 8 bit 0) nos botoes Fujitsu de modo/temperatura
// que foram aprendidos com power=0 — sem o bit, o ar so ajusta se ja estiver
// ligado; com ele, o botao liga o aparelho e aplica o estado.
// Pula botoes de configuracao (Censor*, sleep, Cancelar) e frames curtos de 7B
// (Desligar/poderoso/aleta — comandos dedicados, sem flag de power).
// Checksum: b8 +=1 soma 1 no total -> b15 -=1 (preserva a convencao do botao).
//
// Uso: node metodos/fujitsu-power-on.js [dry-run]

const { getSession, api, findRemote } = require('../lib/positivo-client');
const { decodePulse, pulseToBytes, patchPulseBits } = require('../lib/ir-pulse');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const REMOTES = ['Fujitsu sala', 'fujitsu quarto', 'Fujitsu Livia'];
const SKIP = /censor|sleep|cancel/i;

(async () => {
  const dryRun = process.argv.includes('dry-run');
  const sid = await getSession({ quiet: true });

  for (const name of REMOTES) {
    const { gateway, remote } = await findRemote(sid, name);
    const gw = gateway.deviceId;
    const keys = await api('tuya.m.infrared.learn.get',
      { devId: gw, gwId: gw, subDevId: remote.devId, vender: '3' }, sid);

    let patched = 0, skipped = 0;
    for (const k of keys) {
      const btn = (k.keyName || '').trim();
      const dur = decodePulse(k.compressPulse);
      const bytes = pulseToBytes(dur);
      if (bytes.length !== 16 || SKIP.test(btn)) { skipped++; continue; }
      if (bytes[8] & 1) { skipped++; continue; } // ja liga

      const newBytes = bytes.slice();
      newBytes[8] |= 1;
      newBytes[15] = (newBytes[15] - 1 + 256) % 256;
      if (dryRun) { console.log(`${name} | ${btn} -> power=1 (b8 ${bytes[8].toString(16)}->${newBytes[8].toString(16)})`); patched++; continue; }

      const newDur = patchPulseBits(dur, newBytes);
      const out = Buffer.alloc(newDur.length * 2);
      newDur.forEach((d, i) => out.writeUInt16LE(d, i * 2));
      const obj = { id: k.id, fid: k.keyId, pulse: out.toString('hex'), fname: btn, fkey: k.key };
      let ok = false;
      for (const action of ['tuya.m.infrared.learn.save', 'thing.m.infrared.learn.save']) {
        try {
          await api(action, { gwId: gw, learningKeyJSON: JSON.stringify(obj), subDevId: remote.devId, vender: '3' }, sid, { v: '1.0' });
          ok = true; break;
        } catch (e) { console.log(`   ${action} -> ${e.message.slice(0, 60)}`); }
      }
      console.log(`${name} | ${btn} ${ok ? '-> power=1 ✓' : 'FALHOU'}`);
      if (ok) patched++;
      await sleep(300);
    }
    console.log(`== ${name}: ${patched} corrigidos, ${skipped} inalterados`);
  }
})().catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
