// Tarefa 2: tira o movimento da aleta de "turbo quente" e "q 25" no DIY gree.
// Limpa SwingAuto (byte0 bit6) e SwingV (byte4 nibble baixo) em rep0 e
// SwingAuto em rep1; checksum não muda (bits alterados não entram na soma).
// Atualiza cada botão via learn.save + learningKeyJSON (ids vivos) e verifica
// relendo o learn.get e decodificando. Uso: node fix-gree-swing.js
const { getSession, api, findRemote } = require('./lib/positivo-client');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function decodeDur(hex) {
  const buf = Buffer.from(hex, 'hex');
  const dur = [];
  for (let i = 0; i + 1 < buf.length; i += 2) dur.push(buf.readUInt16LE(i));
  return dur;
}
function hexFromDur(dur) {
  const out = Buffer.alloc(dur.length * 2);
  dur.forEach((d, i) => out.writeUInt16LE(d, i * 2));
  return out.toString('hex');
}
function decRep(seg) {
  const getbits = (start, n) => {
    const b = [];
    for (let i = 0; i < n; i++) b.push(seg[start + i * 2 + 1] > 1000 ? 1 : 0);
    return b;
  };
  const tobytes = (bits) => {
    const by = [];
    for (let j = 0; j < 32; j += 8) {
      let v = 0;
      for (let k = 0; k < 8; k++) v |= bits[j + k] << k;
      by.push(v);
    }
    return by;
  };
  return tobytes(getbits(2, 32)).concat(tobytes(getbits(74, 32)));
}
function cksum(by) {
  const s = 10 + (by[0] & 0xF) + (by[1] & 0xF) + (by[2] & 0xF) + (by[3] & 0xF)
    + (by[4] >> 4) + (by[5] >> 4) + (by[6] >> 4);
  return (s & 0xF) === (by[7] >> 4);
}
function framesOf(dur) {
  const reps = [];
  for (let r = 0; r < 3; r++) reps.push(decRep(dur.slice(r * 140, (r + 1) * 140)));
  return reps;
}
function med(a) { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; }
function fmt(by) { return by.map((x) => x.toString(16).padStart(2, '0')).join(' '); }

function buildSwingOff(btn) {
  const dur = decodeDur(btn.compressPulse);
  const spaces = dur.filter((d, i) => i % 2 === 1 && d < 5000);
  const oneSpace = med(spaces.filter((d) => d > 1000));
  const zeroSpace = med(spaces.filter((d) => d <= 1000));
  const flip = (idx, to) => { if ((dur[idx] > 1000 ? 1 : 0) !== to) dur[idx] = to ? oneSpace : zeroSpace; };
  flip(15, 0);   // rep0 byte0 bit6 SwingAuto
  flip(75, 0);   // rep0 byte4 bit0 SwingV
  flip(155, 0);  // rep1 byte0 bit6 SwingAuto
  return hexFromDur(dur);
}

(async () => {
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, 'gree');
  const gw = gateway.deviceId;
  const targets = ['turbo quente', 'q 25'];
  for (const tname of targets) {
    const live = await api('tuya.m.infrared.learn.get', { devId: gw, gwId: gw, subDevId: remote.devId, vender: '3' }, sid);
    const btn = live.find((k) => k.keyName.trim() === tname);
    if (!btn) { console.log(tname, 'NAO ENCONTRADO'); continue; }
    const before = framesOf(decodeDur(btn.compressPulse));
    console.log(`--- ${tname} (id=${btn.id} keyId=${btn.keyId}) antes:`);
    before.forEach((by, i) => console.log(`  rep${i}: ${fmt(by)} cks=${cksum(by) ? 'OK' : 'FALHOU'} SwingAuto=${(by[0] >> 6) & 1} SwingV=${by[4] & 0xF}`));
    if (((before[0][0] >> 6) & 1) === 0 && (before[0][4] & 0xF) === 0) { console.log('  já sem aleta, pulando'); continue; }
    const hex = buildSwingOff(btn);
    const afterBuild = framesOf(decodeDur(hex));
    console.log('  depois (a enviar):');
    afterBuild.forEach((by, i) => console.log(`  rep${i}: ${fmt(by)} cks=${cksum(by) ? 'OK' : 'FALHOU'} SwingAuto=${(by[0] >> 6) & 1} SwingV=${by[4] & 0xF}`));
    const learningKeyJSON = JSON.stringify({ id: btn.id, fid: btn.keyId, pulse: hex, fname: btn.keyName, fkey: btn.key });
    let ok = false;
    for (const action of ['tuya.m.infrared.learn.save', 'thing.m.infrared.learn.save']) {
      try {
        const res = await api(action, { gwId: gw, learningKeyJSON, subDevId: remote.devId, vender: '3' }, sid, '1.0');
        console.log(' ', action, '-> OK', JSON.stringify(res)); ok = true; break;
      } catch (e) { console.log(' ', action, '->', e.message); }
    }
    await sleep(500);
    const live2 = await api('tuya.m.infrared.learn.get', { devId: gw, gwId: gw, subDevId: remote.devId, vender: '3' }, sid);
    const btn2 = live2.find((k) => k.keyName.trim() === tname);
    const fr2 = framesOf(decodeDur(btn2.compressPulse));
    console.log(`  verificação ao vivo (salvo=${ok}):`);
    fr2.forEach((by, i) => console.log(`  rep${i}: ${fmt(by)} cks=${cksum(by) ? 'OK' : 'FALHOU'} SwingAuto=${(by[0] >> 6) & 1} SwingV=${by[4] & 0xF}`));
    console.log('  pulso ao vivo == pulso enviado:', btn2.compressPulse === hex);
  }
})().catch((e) => { console.error('ERRO', e.message); process.exit(1); });
