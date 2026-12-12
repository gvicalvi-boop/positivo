// Constrói os pulsos corrigidos do Gree (decodificação validada contra
// IRremoteESP8266 ir_Gree.h + ir_Kelvinator.cpp calcBlockChecksum).
// - power off: a partir do F22, limpa power1 (byte0 bit3) e power2 (byte2 bit6)
//   em rep0 e rep1, recalcula checksum (byte7 nibble alto).
// - swing off: em "turbo quente" e "q 25", limpa SwingAuto (byte0 bit6) e
//   SwingV (byte4 nibble baixo) em rep0, e SwingAuto em rep1.
// Só reescreve os espaços dos bits alterados (mediana 1/0 do próprio botão).
// Uso: node build-gree-pulses.js
const fs = require('fs');
const SRC = '/home/hatch/workspace/positivo/gree-botoes-completo.json';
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
// decodifica 1 repetição (140 durações) -> 8 bytes LSB-first por byte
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

const data = JSON.parse(fs.readFileSync(SRC, 'utf8'));
const byName = {};
for (const b of data.botoes) byName[b.nome.trim()] = b;

function buildPulse(btn, changes) {
  // changes: [{rep, byte, bit, to}] — byte 0..7 do frame, bit 0..7, to 0|1
  const dur = decodeDur(btn.compressPulse);
  const spaces = dur.filter((d, i) => i % 2 === 1 && d < 5000);
  const oneSpace = med(spaces.filter((d) => d > 1000));
  const zeroSpace = med(spaces.filter((d) => d <= 1000));
  for (const c of changes) {
    const base = c.rep * 140;
    const block = c.byte < 4 ? 1 : 2;
    const bitInBlock = (c.byte % 4) * 8 + c.bit;
    const start = block === 1 ? 2 : 74;
    const idx = base + start + bitInBlock * 2 + 1; // espaço do bit
    const cur = dur[idx] > 1000 ? 1 : 0;
    if (cur !== c.to) dur[idx] = c.to ? oneSpace : zeroSpace;
  }
  return hexFromDur(dur);
}
function show(name, hex) {
  const dur = decodeDur(hex);
  const fr = framesOf(dur);
  console.log(`--- ${name}`);
  fr.forEach((by, i) => console.log(`  rep${i}: ${by.map((x) => x.toString(16).padStart(2, '0')).join(' ')} cks=${cksum(by) ? 'OK' : 'FALHOU'}`));
}

// --- Task 1: power off a partir do F22 ---
const f22 = byName['F22'];
const powerOffHex = buildPulse(f22, [
  { rep: 0, byte: 0, bit: 3, to: 0 }, // power1
  { rep: 0, byte: 2, bit: 6, to: 0 }, // power2
  { rep: 0, byte: 7, bit: 7, to: 1 }, // checksum 5 -> D
  { rep: 1, byte: 0, bit: 3, to: 0 },
  { rep: 1, byte: 2, bit: 6, to: 0 },
  { rep: 1, byte: 7, bit: 7, to: 0 }, // checksum 9 -> 1
]);
fs.writeFileSync(`${OUTDIR}/gree-power-off-pulse.hex`, powerOffHex);
console.log('power-off hex salvo, chars:', powerOffHex.length);
show('power off (de F22)', powerOffHex);
show('F22 original', f22.compressPulse);

// --- Task 2: swing off ---
for (const name of ['turbo quente', 'q 25']) {
  const btn = byName[name];
  const hex = buildPulse(btn, [
    { rep: 0, byte: 0, bit: 6, to: 0 }, // SwingAuto
    { rep: 0, byte: 4, bit: 0, to: 0 }, // SwingV bit0 (1 -> 0)
    { rep: 1, byte: 0, bit: 6, to: 0 }, // SwingAuto rep1
  ]);
  const slug = name.replace(/[^a-z0-9]+/g, '-');
  fs.writeFileSync(`${OUTDIR}/gree-${slug}-sem-aleta-pulse.hex`, hex);
  console.log(`${name}: hex salvo, chars:`, hex.length);
  show(`${name} corrigido`, hex);
  show(`${name} original`, btn.compressPulse);
}
