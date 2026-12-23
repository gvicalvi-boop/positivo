// Laboratório Gree: sintetiza variantes do frame de 8 bytes patchando um botão
// template do remoto (preserva os timings/jitter da captura), recalcula o
// checksum de cada repetição e mostra/envia/salva o resultado.
//
// Mapa de bits (IRremoteESP8266 ir_Gree.h, validado nas capturas):
//   B0: mode(0-2) | power(3) | fan(4-5) | swingAuto(6) | sleep(7)
//   B1: temp-16(0-3) | timerHalfHr(4) | timerTensHr-BCD(5-6) | timerOn(7)
//   B2: timerHours-BCD(0-3) | turbo(4) | light(5) | power2/ModelA(6) | xfan(7)
//   B3: tempExtraF(2) | useFahrenheit(3) | 0b0101 em (4-6)
//   B4: swingV(0-3) | swingH(4-6)
//   B5: displayTemp(0-1) | iFeel(2) | 0b100?(3-5) | wifi(6)
//   B7: econoFlag(2) | checksum(4-7)
// Checksum: high nibble do B7 = (10 + nibbles baixos B0-3 + nibbles altos
// B4-6) mod 16. Presets que mexem em nibble ALTO de B4/B5/B6 mudam o checksum.
//
// Uso:
//   node metodos/gree-lab.js --list
//   node metodos/gree-lab.js <preset> [mais presets] [opções]
// Opções: --remoto "Gree especiais"  --template F22  --temp N  --fan 0-3
//         --send (emite pelo gateway)  --save "nome" (adiciona botão)
//         --reps N (padrão 3; "Desligar" capturado usava 2)
require('dotenv').config();
const { getSession, api, findRemote, sendDps } = require('../lib/positivo-client');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const REP = 140;
const MODES = ['auto', 'frio', 'dry', 'ventilar', 'quente', 'econo5'];
const SWINGV = { ultima: 0, auto: 1, cima: 2, meiocima: 3, meio: 4, meiobaxo: 5, baixo: 6, varrebaixo: 7, varremeio: 9, varrecima: 11 };
const SWINGH = { off: 0, auto: 1, esqmax: 2, esq: 3, meio: 4, dir: 5, dirmax: 6 };

// ── codec ──────────────────────────────────────────────
function decodeDur(hex) {
  const buf = Buffer.from(hex, 'hex');
  const dur = [];
  for (let i = 0; i + 1 < buf.length; i += 2) dur.push(buf.readUInt16LE(i));
  return dur;
}
function hexFromDur(dur) {
  const out = Buffer.alloc(dur.length * 2);
  dur.forEach((d, i) => out.writeUInt16LE(Math.round(d), i * 2));
  return out.toString('hex');
}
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
function cksumNibble(by) {
  return (10 + (by[0] & 0xf) + (by[1] & 0xf) + (by[2] & 0xf) + (by[3] & 0xf)
    + (by[4] >> 4) + (by[5] >> 4) + (by[6] >> 4)) & 0xf;
}
function fmt(by) { return by.map((x) => x.toString(16).padStart(2, '0')).join(' '); }
function describe(by) {
  const f = {
    modo: MODES[by[0] & 7] || `?${by[0] & 7}`, power: (by[0] & 8) && (by[2] & 0x40) ? 'ON' : 'off',
    temp: (by[1] & 0xf) + 16, fan: (by[0] >> 4) & 3, swingAuto: (by[0] >> 6) & 1, sleep: (by[0] >> 7) & 1,
    timerOn: (by[1] >> 7) & 1, timerMin: ((by[1] >> 5) & 3) * 600 + (by[2] & 0xf) * 60 + ((by[1] >> 4) & 1) * 30,
    turbo: (by[2] >> 4) & 1, luz: (by[2] >> 5) & 1, xfan: (by[2] >> 7) & 1,
    fahrenheit: (by[3] >> 3) & 1, swingV: by[4] & 0xf, swingH: (by[4] >> 4) & 7,
    dispTemp: by[5] & 3, ifeel: (by[5] >> 2) & 1, wifi: (by[5] >> 6) & 1, econoFlag: (by[7] >> 2) & 1,
  };
  const BOOL = new Set(['swingAuto', 'sleep', 'timerOn', 'turbo', 'luz', 'xfan', 'fahrenheit', 'ifeel', 'wifi', 'econoFlag']);
  return Object.entries(f).filter(([, v]) => v !== 0 && v !== 'auto' && v !== false)
    .map(([k, v]) => `${k}=${BOOL.has(k) ? 'on' : v}`).join(' ');
}

// reescreve os 64 bits de uma repetição nos espaços do template
function writeRep(dur, r, bytes, one, zero) {
  const off = r * REP;
  for (let i = 0; i < 32; i++) dur[off + 3 + i * 2] = (bytes[i >> 3] >> (i & 7)) & 1 ? one : zero;
  for (let i = 0; i < 32; i++) dur[off + 75 + i * 2] = (bytes[4 + (i >> 3)] >> (i & 7)) & 1 ? one : zero;
}
function applyChecksum(bytes) {
  bytes[7] = (bytes[7] & 0x0f) | (cksumNibble(bytes) << 4);
}

// ── presets: f(b) aplica no frame (8 bytes). Aplica-se em rep0 e rep1. ──
const setTimer = (mins) => (b) => {
  const h = Math.min(Math.floor(mins / 60), 24);
  b[1] = (b[1] & 0x0f) | ((mins % 60) >= 30 ? 0x10 : 0) | ((Math.floor(h / 10) & 3) << 5) | (mins >= 30 ? 0x80 : 0);
  b[2] = (b[2] & 0xf0) | (h % 10);
};
const setSwingV = (pos, auto) => (b) => {
  b[0] = auto ? b[0] | 0x40 : b[0] & ~0x40;
  b[4] = (b[4] & 0xf0) | (pos & 0xf);
};
const setSwingH = (pos) => (b) => { b[4] = (b[4] & 0x0f) | ((pos & 7) << 4); };
const setBit = (byte, bit, on = true) => (b) => { b[byte] = on ? b[byte] | (1 << bit) : b[byte] & ~(1 << bit); };
const setMode = (m) => (b) => {
  b[0] = (b[0] & ~7) | (m & 7);
  if (m === 0) b[1] = (b[1] & 0xf0) | 9;          // auto trava 25 °C
  if (m === 2) b[0] = (b[0] & ~0x30) | 0x10;      // dry trava fan 1
};

const PRESETS = {
  'sleep': setBit(0, 7),                              // modo sono
  'turbo': setBit(2, 4),                              // turbo (B2 b4)
  'xfan': setBit(2, 7),                               // seca serpentina (anti-mofo)
  'econo': setBit(7, 2),                              // flag econo (B7 b2)
  'econo-modo': setMode(5),                           // modo 5 puro (YX1FSF)
  'ifeel': setBit(5, 2),                              // sensor no controle
  'wifi': setBit(5, 6),                               // bit wifi (rep0 já vem 1)
  'display-amb': (b) => { b[5] = (b[5] & ~3) | 2; },  // display mostra temp ambiente
  'display-ext': (b) => { b[5] = (b[5] & ~3) | 3; },  // display mostra temp externa
  'quente': setMode(4), 'dry': setMode(2), 'ventilar': setMode(3), 'auto-modo': setMode(0),
  'aleta-cima': setSwingV(2, false), 'aleta-meio-cima': setSwingV(3, false),
  'aleta-meio': setSwingV(4, false), 'aleta-meio-baixo': setSwingV(5, false),
  'aleta-baixo': setSwingV(6, false),
  'varre-baixo': setSwingV(7, true), 'varre-meio': setSwingV(9, true), 'varre-cima': setSwingV(11, true),
  'aleta-auto': setSwingV(1, true),
  'sh-auto': setSwingH(1), 'sh-esq': setSwingH(3), 'sh-meio': setSwingH(4), 'sh-dir': setSwingH(5),
  'timer-30m': setTimer(30), 'timer-1h': setTimer(60), 'timer-2h': setTimer(120),
  'timer-3h': setTimer(180), 'timer-8h': setTimer(480), 'timer-off': setTimer(0),
};

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--list') || !args.length) {
    console.log('presets:', Object.keys(PRESETS).join(', '));
    console.log('opções : --remoto "Gree especiais" --template F22 --temp N --fan 0-3 --send --save "nome" --reps N');
    return;
  }
  const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
  const remoteName = opt('--remoto', 'Gree especiais');
  const templateName = opt('--template', 'F22');
  const temp = opt('--temp', null) !== null ? Number(opt('--temp')) : null;
  const fan = opt('--fan', null) !== null ? Number(opt('--fan')) : null;
  const saveName = opt('--save', null);
  const reps = Number(opt('--reps', 3));
  const send = args.includes('--send');
  const presets = args.filter((a) => !a.startsWith('--') && !['--remoto', '--template', '--temp', '--fan', '--save', '--reps'].includes(args[args.indexOf(a) - 1]));
  for (const p of presets) if (!PRESETS[p]) throw new Error(`preset desconhecido "${p}" (ver --list)`);

  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, remoteName);
  const keys = await api('tuya.m.infrared.learn.get', { devId: gateway.deviceId, gwId: gateway.deviceId, subDevId: remote.devId, vender: '3' }, sid);
  const btn = keys.find((k) => (k.keyName || '').trim().toLowerCase() === templateName.trim().toLowerCase());
  if (!btn) throw new Error(`template "${templateName}" não achado. Disponíveis: ${keys.map((k) => k.keyName.trim()).join(', ')}`);

  const dur = decodeDur(btn.compressPulse);
  const nReps = Math.floor(dur.length / REP);
  const spaces = dur.filter((d, i) => i % 2 === 1 && d < 5000);
  const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
  const one = med(spaces.filter((d) => d > 1000)), zero = med(spaces.filter((d) => d <= 1000));

  console.log(`remoto   : ${remote.name.trim()} via ${gateway.name}`);
  console.log(`template : "${btn.keyName.trim()}" (${dur.length} durações, ${nReps} reps)`);
  const frames = [];
  for (let r = 0; r < nReps; r++) frames.push(decRep(dur.slice(r * REP, (r + 1) * REP)));
  console.log('antes    :', frames.map((f, i) => `rep${i}[${fmt(f)}]`).join(' '));

  // aplica presets (rep2 é trailer fixo, não mexe). --rep0: só rep0, rep1 fica
  // byte-idêntica ao template (algumas unidades parecem exigir rep1 canônica).
  const onlyRep0 = args.includes('--rep0');
  const repsToPatch = onlyRep0 ? 1 : Math.min(2, nReps);
  for (let r = 0; r < repsToPatch; r++) {
    for (const p of presets) PRESETS[p](frames[r]);
    if (temp !== null) frames[r][1] = (frames[r][1] & 0xf0) | (Math.min(Math.max(temp, 16), 30) - 16);
    if (fan !== null) frames[r][0] = (frames[r][0] & ~0x30) | ((fan & 3) << 4);
    applyChecksum(frames[r]);
  }
  frames.slice(0, Math.min(2, nReps)).forEach((by, i) => {
    console.log(`depois rep${i}: ${fmt(by)} cks=${cksumNibble(by) === (by[7] >> 4) ? 'OK' : 'FALHOU'}`);
    console.log(`          ${describe(by)}`);
  });

  const out = dur.slice(0, reps * REP);
  for (let r = 0; r < Math.min(2, reps); r++) writeRep(out, r, frames[r], one, zero);
  const hex = hexFromDur(out);

  if (!send && !saveName) { console.log('(dry — use --send para emitir ou --save "nome" para criar botão)'); return; }

  if (send) {
    await sendDps(sid, remote.devId, gateway.deviceId, { 1: 'study_key', 3: '', 7: Buffer.from(hex, 'hex').toString('base64') });
    console.log('ENVIADO — observa beep/display/aleta no ar.');
  }
  if (saveName) {
    const live = await api('tuya.m.infrared.learn.get', { devId: gateway.deviceId, gwId: gateway.deviceId, subDevId: remote.devId, vender: '3' }, sid);
    const learningKeyJSON = JSON.stringify({
      id: Math.max(...live.map((k) => k.id)) + 1,
      fid: Math.max(...live.map((k) => k.keyId)) + 1,
      pulse: hex, fname: saveName, fkey: String(Date.now()),
    });
    let ok = false;
    for (const action of ['tuya.m.infrared.learn.save', 'thing.m.infrared.learn.save']) {
      try { await api(action, { gwId: gateway.deviceId, learningKeyJSON, subDevId: remote.devId, vender: '3' }, sid, '1.0'); ok = true; break; }
      catch (e) { console.log(' ', action, '->', e.message.slice(0, 70)); }
    }
    console.log(ok ? `botão "${saveName}" salvo` : 'FALHOU salvar');
    await sleep(400);
  }
}

main().catch((e) => { console.error('ERRO', e.message); process.exit(1); });
