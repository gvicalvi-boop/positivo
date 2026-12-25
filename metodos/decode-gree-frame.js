// Decodifica pulsos aprendidos (compressPulse hex do learn.get) em frames
// Gree de 8 bytes e deriva o estado declarável no painel (extraProperty.key).
//
// Formato do pulso aprendido: durações uint16 LE (mark/space µs).
// Cada repetição: header ~9000/4400 + 67 bits = bytes0-3 + 3 bits extras + bytes4-7.
// Bit = space longo (>1000µs) → 1. Bytes LSB-first.
//
// Frame Gree: byte0 = power(bit0)+modo(bits1-3)+swing(bit6)
//   (0x09=cool sem swing, 0x49=cool+swing, 0x40=off)
// byte1 = temp-16 | byte2 = fan (0x20=S0 auto, 0x40=S1, 0x60=S2)
// byte7 = checksum
// Uso: node metodos/decode-gree-frame.js [subDevId]
const { getSession, api } = require('../lib/positivo-client');
const GW = 'ebbe98ba8c6cfd5355vehg';
const DEFAULT_SUB = 'eb5e3b42c3984dd361nolt'; // Gree especiais

function decodeLearned(hex) {
  const b = Buffer.from(hex, 'hex');
  const d = [];
  for (let i = 0; i + 1 < b.length; i += 2) d.push(b.readUInt16LE(i));
  const reps = [];
  let i = 0;
  while (i + 1 < d.length) {
    if (d[i] > 8000 && d[i] < 10000 && d[i + 1] > 4000 && d[i + 1] < 5000) {
      i += 2;
      const bits = [];
      while (i + 1 < d.length && bits.length < 70) {
        const m = d[i], s = d[i + 1];
        i += 2;
        if (m > 20000) break;
        bits.push(s > 1000 ? 1 : 0);
      }
      if (bits.length >= 67) {
        const bytes = [];
        for (let j = 0; j < 32; j += 8) {
          let v = 0;
          for (let k = 0; k < 8; k++) v |= bits[j + k] << k;
          bytes.push(v);
        }
        const extra = bits[32] | (bits[33] << 1) | (bits[34] << 2);
        for (let j = 35; j < 67; j += 8) {
          let v = 0;
          for (let k = 0; k < 8; k++) v |= bits[j + k] << k;
          bytes.push(v);
        }
        reps.push({ bytes, extra });
      }
    } else i++;
  }
  return reps;
}

// Deriva a tecla de catálogo que declara o estado (extraProperty.key)
function stateKey(bytes) {
  const b0 = bytes[0];
  if ((b0 & 0x0f) === 0 || b0 === 0x40) return 'power_off'; // desligado
  const temp = bytes[1] + 16;
  if (bytes[1] === 0) return 'power_on'; // botão de função (Turbo, Led, aleta) — não muda estado
  const mode = (b0 >> 1) & 7; // 4=frio neste protocolo; mapear pro M da biblioteca
  const modeMap = { 4: 'M0', 0: 'M0', 1: 'M1', 2: 'M3', 3: 'M2', 6: 'M4' };
  const m = modeMap[mode] || 'M0';
  const fanMap = { 0x20: 'S0', 0x40: 'S1', 0x60: 'S2', 0x80: 'S3' };
  const s = fanMap[bytes[2] & 0xf0] || 'S0';
  return `${m}_T${temp}_${s}`;
}

const hex2 = n => n.toString(16).padStart(2, '0');
(async () => {
  const sub = process.argv[2] || DEFAULT_SUB;
  const sid = await getSession({ quiet: true });
  const keys = await api('tuya.m.infrared.learn.get', { gwId: GW, subDevId: sub, vender: '3' }, sid);
  for (const k of keys) {
    const reps = decodeLearned(k.compressPulse);
    const desc = reps.map(r => r.bytes.map(hex2).join(' ')).join(' | ');
    const key = reps.length ? stateKey(reps[0].bytes) : '?';
    console.log(String(k.keyName).padEnd(12), '->', desc.padEnd(52), '| key:', key);
  }
})().catch(e => { console.error('ERRO', e.message); process.exit(1); });
