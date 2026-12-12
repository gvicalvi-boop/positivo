// Recria o botão f21 do DIY gree a partir do F22 (válido): copia o F22 e
// baixa só a temperatura de 22 para 21 °C (byte 1 de 6 para 5) em rep0 e
// rep1, recalculando o checksum (byte 7 nibble alto); rep2 (trailer) fica
// inalterado. Todo o resto (modo, ventilador, swing, turbo, luz) fica
// idêntico ao F22. Atualiza o f21 existente via learn.save + learningKeyJSON
// (ids vivos) e verifica relendo o learn.get. Uso: node rebuild-f21.js
const fs = require('fs');
const { getSession, api, findRemote } = require('./lib/positivo-client');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const BEFORE = '/home/hatch/workspace/positivo/gree-botoes-antes-f21.json';
const OUTDIR = '/home/hatch/workspace/positivo';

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
function cksumVal(by) {
  const s = 10 + (by[0] & 0xF) + (by[1] & 0xF) + (by[2] & 0xF) + (by[3] & 0xF)
    + (by[4] >> 4) + (by[5] >> 4) + (by[6] >> 4);
  return s & 0xF;
}
function cksum(by) { return cksumVal(by) === (by[7] >> 4); }
function framesOf(dur) {
  const reps = [];
  for (let r = 0; r < 3; r++) reps.push(decRep(dur.slice(r * 140, (r + 1) * 140)));
  return reps;
}
function med(a) { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; }
function fmt(by) { return by.map((x) => x.toString(16).padStart(2, '0')).join(' '); }
const TRAILER = '00 00 00 a0 00 00 00 a0';

function buildPulseFromF22(f22hex, newFrames) {
  // Reescreve só os espaços dos bits que diferem entre F22 e newFrames.
  const dur = decodeDur(f22hex);
  const spaces = dur.filter((d, i) => i % 2 === 1 && d < 5000);
  const oneSpace = med(spaces.filter((d) => d > 1000));
  const zeroSpace = med(spaces.filter((d) => d <= 1000));
  const oldFrames = framesOf(dur);
  for (let rep = 0; rep < 2; rep++) {
    for (let byte = 0; byte < 8; byte++) {
      for (let bit = 0; bit < 8; bit++) {
        const oldBit = (oldFrames[rep][byte] >> bit) & 1;
        const newBit = (newFrames[rep][byte] >> bit) & 1;
        if (oldBit === newBit) continue;
        const block = byte < 4 ? 1 : 2;
        const bitInBlock = (byte % 4) * 8 + bit;
        const start = block === 1 ? 2 : 74;
        const idx = rep * 140 + start + bitInBlock * 2 + 1;
        dur[idx] = newBit ? oneSpace : zeroSpace;
      }
    }
  }
  return hexFromDur(dur);
}

(async () => {
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, 'gree');
  const gw = gateway.deviceId;
  const live = await api('tuya.m.infrared.learn.get', { devId: gw, gwId: gw, subDevId: remote.devId, vender: '3' }, sid);
  const f22 = live.find((k) => k.keyName.trim() === 'F22');
  const f21 = live.find((k) => k.keyName.trim() === 'f21');
  if (!f22 || !f21) { console.log('F22 ou f21 não encontrado. F22:', !!f22, 'f21:', !!f21); process.exit(1); }
  console.log(`f21 vivo: id=${f21.id} keyId=${f21.keyId} key=${f21.key} pulseChars=${f21.compressPulse.length}`);
  console.log(`F22 vivo: id=${f22.id} keyId=${f22.keyId} pulseChars=${f22.compressPulse.length}`);

  // --- valida o F22 como base ---
  const f22Dur = decodeDur(f22.compressPulse);
  if (f22Dur.length !== 420) { console.log('ABORTAR: F22 não tem 420 durações:', f22Dur.length); process.exit(1); }
  const f22Fr = framesOf(f22Dur);
  console.log('F22 rep0:', fmt(f22Fr[0]), 'cks=' + (cksum(f22Fr[0]) ? 'OK' : 'FALHOU'));
  console.log('F22 rep1:', fmt(f22Fr[1]), 'cks=' + (cksum(f22Fr[1]) ? 'OK' : 'FALHOU'));
  console.log('F22 rep2:', fmt(f22Fr[2]), fmt(f22Fr[2]) === TRAILER ? '[trailer]' : '[NÃO É TRAILER]');
  for (const r of [0, 1]) {
    const by = f22Fr[r];
    if ((by[0] & 0x7) !== 1 || ((by[1] & 0xF) + 16) !== 22 || !cksum(by)) {
      console.log(`ABORTAR: F22 rep${r} não é frio 22°C com checksum OK`); process.exit(1);
    }
  }
  if (fmt(f22Fr[2]) !== TRAILER) { console.log('ABORTAR: F22 rep2 não é o trailer fixo'); process.exit(1); }

  // --- registra o f21 atual (só leitura) ---
  const f21Fr = framesOf(decodeDur(f21.compressPulse));
  console.log('f21 atual rep0:', fmt(f21Fr[0]), 'cks=' + (cksum(f21Fr[0]) ? 'OK' : 'FALHOU'));
  console.log('f21 atual rep1:', fmt(f21Fr[1]), 'cks=' + (cksum(f21Fr[1]) ? 'OK' : 'FALHOU'));
  console.log('f21 atual rep2:', fmt(f21Fr[2]), 'cks=' + (cksum(f21Fr[2]) ? 'OK' : 'FALHOU'));

  // --- constrói o f21 novo: cópia do F22, byte1 6 -> 5, checksum recalculado ---
  const newFrames = f22Fr.map((by) => [...by]);
  for (const r of [0, 1]) {
    newFrames[r][1] = (newFrames[r][1] & 0xF0) | 5; // temp 21
    newFrames[r][7] = (cksumVal(newFrames[r]) << 4) | (newFrames[r][7] & 0x0F);
  }
  console.log('f21 novo rep0:', fmt(newFrames[0]), 'cks=' + (cksum(newFrames[0]) ? 'OK' : 'FALHOU'));
  console.log('f21 novo rep1:', fmt(newFrames[1]), 'cks=' + (cksum(newFrames[1]) ? 'OK' : 'FALHOU'));
  const newHex = buildPulseFromF22(f22.compressPulse, newFrames);

  // --- valida o pulso construído antes de enviar ---
  const builtDur = decodeDur(newHex);
  const builtFr = framesOf(builtDur);
  let okBuild = builtDur.length === 420 && fmt(builtFr[2]) === TRAILER;
  for (const r of [0, 1]) {
    const same = [0, 2, 3, 4, 5, 6].every((b) => builtFr[r][b] === f22Fr[r][b]);
    const tempOk = ((builtFr[r][1] & 0xF) + 16) === 21 && (builtFr[r][1] & 0xF0) === (f22Fr[r][1] & 0xF0);
    if (!same || !tempOk || !cksum(builtFr[r])) okBuild = false;
    console.log(`  validação rep${r}: temp=${(builtFr[r][1] & 0xF) + 16} cks=${cksum(builtFr[r]) ? 'OK' : 'FALHOU'} resto-idêntico=${same}`);
  }
  if (!okBuild) { console.log('ABORTAR: pulso construído não validou'); process.exit(1); }
  fs.writeFileSync(`${OUTDIR}/gree-f21-pulse.hex`, newHex);
  console.log('pulso novo salvo em gree-f21-pulse.hex, chars:', newHex.length);

  // --- atualiza o f21 existente (mesmo id/fid/fkey vivos) ---
  const learningKeyJSON = JSON.stringify({ id: f21.id, fid: f21.keyId, pulse: newHex, fname: f21.keyName, fkey: f21.key });
  let ok = false;
  for (const action of ['tuya.m.infrared.learn.save', 'thing.m.infrared.learn.save']) {
    try {
      const res = await api(action, { gwId: gw, learningKeyJSON, subDevId: remote.devId, vender: '3' }, sid, '1.0');
      console.log(' ', action, '-> OK', JSON.stringify(res)); ok = true; break;
    } catch (e) { console.log(' ', action, '->', e.message); }
  }
  if (!ok) { console.log('FALHOU atualizar o f21. Nada foi alterado no controle.'); process.exit(1); }

  // --- verificação ao vivo ---
  await sleep(500);
  const live2 = await api('tuya.m.infrared.learn.get', { devId: gw, gwId: gw, subDevId: remote.devId, vender: '3' }, sid);
  console.log('total de botões depois:', live2.length);
  const f21b = live2.find((k) => k.keyName.trim() === 'f21');
  console.log('pulso ao vivo == pulso enviado:', f21b.compressPulse === newHex);
  const liveFr = framesOf(decodeDur(f21b.compressPulse));
  liveFr.forEach((by, i) => console.log(`  ao vivo rep${i}: ${fmt(by)} cks=${cksum(by) ? 'OK' : 'FALHOU'}${fmt(by) === TRAILER ? ' [trailer]' : ''} temp=${(by[1] & 0xF) + 16}°C`));
  // outros botões inalterados (compara com o backup de antes)
  const before = JSON.parse(fs.readFileSync(BEFORE, 'utf8'));
  const beforeByName = {};
  for (const b of before.botoes) beforeByName[b.nome.trim()] = b;
  let othersOk = true;
  for (const k of live2) {
    const name = k.keyName.trim();
    if (name === 'f21') continue;
    const prev = beforeByName[name];
    if (!prev || prev.compressPulse !== k.compressPulse) { console.log('  ATENÇÃO: botão alterado/divergente:', name); othersOk = false; }
  }
  console.log('outros botões inalterados:', othersOk);
  // atualiza o backup atual com o estado novo
  fs.writeFileSync(`${OUTDIR}/gree-botoes-completo.json`, JSON.stringify({
    remoto: remote.name, gateway: gateway.name, gatewayDeviceId: gw,
    remoteId: remote.devId, total: live2.length, salvoEm: new Date().toISOString(),
    botoes: live2.map(k => ({ nome: k.keyName, id: k.id, keyId: k.keyId, key: k.key, compressPulse: k.compressPulse }))
  }, null, 2));
  console.log('backup atual atualizado: gree-botoes-completo.json | total:', live2.length);
})().catch((e) => { console.error('ERRO', e.message); process.exit(1); });
