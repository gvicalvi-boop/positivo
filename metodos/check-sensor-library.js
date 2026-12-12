#!/usr/bin/env node
// Checa o bit do sensor de presenca (byte 14 bit 0) nos botoes de um remoto
// DE BIBLIOTECA (ex: "Ar Condicionado quarto"), a partir do backup JSON.
// Uso: node check-sensor-library.js [arquivo-backup.json]
// Formato descoberto em 2026-12-12: o dps['4'] (compressPulse do keydata.get)
// de botoes de quadro de 16 bytes vem como "01%&" + 36 hex + "@^".
// O hex, com cada byte bit-revertido, contem o quadro Fujitsu de 16 bytes
// (assinatura 14 63 00 10 10 fe). Byte 14 bit 0 = sensor (0x20 off, 0x21 on).
// O checksum (byte 15) valida a decodificacao. "power off" usa outro formato
// (comando curto TurnOff, 7 bytes, sem bit de sensor) e e ignorado aqui.
const fs = require('fs');
const path = require('path');

function bitrev(b) { return parseInt(b.toString(2).padStart(8, '0').split('').reverse().join(''), 2); }

function decodeFrame(s) {
  if (!s.startsWith('01%&') || !s.endsWith('@^')) return null;
  const raw = Buffer.from(s.slice(4, -2), 'hex');
  const rev = Buffer.from(raw.map(bitrev));
  const idx = rev.indexOf(Buffer.from([0x14, 0x63]));
  if (idx < 0 || rev.length < idx + 16) return null;
  return rev.slice(idx, idx + 16);
}

function checksumOk(f) {
  return f.length === 16 && f[15] === (256 - (f.slice(7, 15).reduce((a, x) => a + x, 0) % 256)) % 256;
}

const file = process.argv[2] || '/home/hatch/workspace/positivo/ar-condicionado-quarto-botoes-completo.json';
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
let on = [], off = [], bad = [], other = [];
for (const b of data.botoes) {
  const f = decodeFrame(b.dps['4']);
  if (!f) { other.push(b.nome); continue; }
  if (!checksumOk(f)) { bad.push(b.nome); continue; }
  (f[14] & 1 ? on : off).push(b.nome);
}
console.log('remoto:', data.remoto, '| total:', data.botoes.length);
console.log('sensor OFF:', off.length, '| sensor ON:', on.length);
console.log('checksum invalido:', bad);
console.log('outro formato (ex: power off, comando curto):', other);
if (on.length) console.log('com sensor ON:', on.join(', '));
