// Varredura cega de bits do frame Gree — alto→baixo. Cada envio togglea UM bit
// do frame template (rep0 e rep1), recalcula checksum e emite. A unidade
// rejeita silenciosamente o que não reconhece: beep = bit reconhecido.
//
// Uso: node metodos/gree-sweep.js [--template F22] [--gap 7] [--from N]
//      [--only 5,12,30] [--remoto "Gree especiais"] [--dry]
// --from N começa no envio N (retomada); --dry só lista a tabela.
require('dotenv').config();
const { getSession, api, findRemote, sendDps } = require('../lib/positivo-client');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const REP = 140;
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
function writeRep(dur, r, bytes, one, zero) {
  const off = r * REP;
  for (let i = 0; i < 32; i++) dur[off + 3 + i * 2] = (bytes[i >> 3] >> (i & 7)) & 1 ? one : zero;
  for (let i = 0; i < 32; i++) dur[off + 75 + i * 2] = (bytes[4 + (i >> 3)] >> (i & 7)) & 1 ? one : zero;
}
const fmt = (by) => by.map((x) => x.toString(16).padStart(2, '0')).join(' ');

// Lista de mutações, alto→baixo: {byte, bit} toggle ou {byte, mask, val} write.
// Pulamos: B7 b4-7 (checksum), B0 b3 (power — desligaria o ar no meio do sweep).
const MUTS = [];
MUTS.push({ label: 'B7 b3 reservado', byte: 7, bit: 3 });
MUTS.push({ label: 'B7 b2 econo/STHT', byte: 7, bit: 2 });
MUTS.push({ label: 'B7 b1 reservado', byte: 7, bit: 1 });
MUTS.push({ label: 'B7 b0 reservado', byte: 7, bit: 0 });
for (let b = 7; b >= 0; b--) MUTS.push({ label: `B6 b${b} (rep0 sempre 0x00)`, byte: 6, bit: b });
MUTS.push({ label: 'B5 b7 reservado (template=1→0)', byte: 5, bit: 7 });
MUTS.push({ label: 'B5 b6 wifi (template=1→0)', byte: 5, bit: 6 });
MUTS.push({ label: 'B5 b5 desconhecido', byte: 5, bit: 5 });
MUTS.push({ label: 'B5 b4 desconhecido', byte: 5, bit: 4 });
MUTS.push({ label: 'B5 b3 desconhecido', byte: 5, bit: 3 });
MUTS.push({ label: 'B5 b1 displayTemp hi', byte: 5, bit: 1 });
MUTS.push({ label: 'B5 b0 displayTemp lo', byte: 5, bit: 0 });
for (let b = 7; b >= 0; b--) MUTS.push({ label: `B4 b${b} ${b > 3 ? 'swingH' : 'swingV'}`, byte: 4, bit: b });
MUTS.push({ label: 'B3 b3 useFahrenheit', byte: 3, bit: 3 });
MUTS.push({ label: 'B3 b2 tempExtraF', byte: 3, bit: 2 });
MUTS.push({ label: 'B3 b1 reservado', byte: 3, bit: 1 });
MUTS.push({ label: 'B3 b0 valve/fresh-air', byte: 3, bit: 0 });
MUTS.push({ label: 'B2 b3 timerH bit3', byte: 2, bit: 3 });
MUTS.push({ label: 'B2 b2 timerH bit2', byte: 2, bit: 2 });
MUTS.push({ label: 'B2 b1 timerH bit1', byte: 2, bit: 1 });
MUTS.push({ label: 'B2 b0 timerH bit0', byte: 2, bit: 0 });
MUTS.push({ label: 'B1 b7 timerEnabled', byte: 1, bit: 7 });
MUTS.push({ label: 'B1 b6 timerTensHr', byte: 1, bit: 6 });
MUTS.push({ label: 'B1 b5 timerTensHr', byte: 1, bit: 5 });
MUTS.push({ label: 'B1 b4 timerHalfHr', byte: 1, bit: 4 });
MUTS.push({ label: 'B0 b7 sleep', byte: 0, bit: 7 });
// modos não documentados: 5=econo(YX1FSF), 6 e 7 = reservados (suspeita de teste de fábrica)
MUTS.push({ label: 'MODO=7 (reservado)', byte: 0, mask: 7, val: 7 });
MUTS.push({ label: 'MODO=6 (reservado)', byte: 0, mask: 7, val: 6 });
MUTS.push({ label: 'MODO=5 (econo)', byte: 0, mask: 7, val: 5 });

async function main() {
  const args = process.argv.slice(2);
  const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
  const gap = Number(opt('--gap', 7)) * 1000;
  const from = Number(opt('--from', 1));
  const only = opt('--only', null)?.split(',').map(Number);
  const dry = args.includes('--dry');
  const remoteName = opt('--remoto', 'Gree especiais');
  const templateName = opt('--template', 'F22');

  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, remoteName);
  const keys = await api('tuya.m.infrared.learn.get', { devId: gateway.deviceId, gwId: gateway.deviceId, subDevId: remote.devId, vender: '3' }, sid);
  const btn = keys.find((k) => (k.keyName || '').trim().toLowerCase() === templateName.trim().toLowerCase());
  if (!btn) throw new Error(`template "${templateName}" não achado`);

  const dur = decodeDur(btn.compressPulse);
  const nReps = Math.floor(dur.length / REP);
  const spaces = dur.filter((d, i) => i % 2 === 1 && d < 5000);
  const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
  const one = med(spaces.filter((d) => d > 1000)), zero = med(spaces.filter((d) => d <= 1000));
  const base = [];
  for (let r = 0; r < nReps; r++) base.push(decRep(dur.slice(r * REP, (r + 1) * REP)));

  console.log(`template "${btn.keyName.trim()}" rep0=[${fmt(base[0])}] rep1=[${fmt(base[1])}]`);
  console.log(`${MUTS.length} mutações, gap ${gap / 1000}s. Beep = bit reconhecido → anota o #\n`);

  for (let n = 1; n <= MUTS.length; n++) {
    const m = MUTS[n - 1];
    if (n < from || (only && !only.includes(n))) continue;
    const frames = base.map((b) => b.slice());
    for (let r = 0; r < Math.min(2, nReps); r++) {
      if (m.mask !== undefined) frames[r][m.byte] = (frames[r][m.byte] & ~m.mask) | (m.val & m.mask);
      else frames[r][m.byte] ^= (1 << m.bit);
      frames[r][7] = (frames[r][7] & 0x0f) | (cksumNibble(frames[r]) << 4);
    }
    console.log(`#${String(n).padStart(2)} ${m.label.padEnd(32)} rep0=[${fmt(frames[0])}]`);
    if (dry) continue;
    const out = dur.slice();
    for (let r = 0; r < Math.min(2, nReps); r++) writeRep(out, r, frames[r], one, zero);
    await sendDps(sid, remote.devId, gateway.deviceId, { 1: 'study_key', 3: '', 7: Buffer.from(hexFromDur(out), 'hex').toString('base64') });
    await sleep(gap);
  }
  console.log('\nfim da varredura');
}

main().catch((e) => { console.error('ERRO', e.message); process.exit(1); });
