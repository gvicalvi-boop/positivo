// Decodificador standalone do protocolo Gree (DIY gree, gateway escritório).
// Lógica extraída fielmente de metodos/build-gree-pulses.js e
// metodos/fix-gree-swing.js (decodificação validada contra o IRremoteESP8266
// ir_Gree.h e o checksum Kelvinator).
//
// Formato do pulso: compressPulse hex = durações uint16 little-endian em µs,
// alternando marca/espaço. Cada repetição tem 140 durações; o pulso completo
// tem 3 repetições (420 durações). Cada repetição decodifica para um frame de
// 8 bytes, LSB-first por byte: os 4 primeiros bytes vêm das durações 2..65
// (32 bits) e os 4 últimos das durações 74..137. Bit = espaço > 1000 µs.
//
// Frame (8 bytes):
//   byte 0: modo (bits 0-2: 0=Auto, 1=Frio, 2=Dry, 3=Ventilar, 4=Quente),
//           power1 (bit 3), ventilador grosso (bits 4-5: 0=Auto, 1=Baixo,
//           2=Médio, 3=Alto), SwingAuto (bit 6)
//   byte 1: temperatura - 16 (nibble baixo)
//   byte 2: turbo (bit 4), luz (bit 5), power2 (bit 6)
//   byte 3: varia por repetição (0x50 rep0, 0x70 rep1, 0xa0 rep2)
//   byte 4: swing vertical (nibble baixo; 1 = aleta em automático)
//   byte 5: 0xc0 na rep0, 0x00 nas demais
//   byte 6: velocidade fina do ventilador na rep1 (V1/V2 compartilham o
//           valor grosso 1 e V3/V4 o 2; o passo fino vive na rep1)
//   byte 7: checksum no nibble alto: soma = 10 + nibbles baixos dos bytes
//           0-3 + nibbles altos dos bytes 4-6, mod 16
// Power off = power1 (byte0 bit3) e power2 (byte2 bit6) ambos em 0.
// A rep2 é um trailer fixo (00 00 00 a0 00 00 00 a0), não um frame de estado.
//
// Ressalvas: a polaridade do bit de luz (byte2 bit5) é inferida — ele estava
// em 1 só nas capturas F22-F24. O botão f21 tem captura suspeita (422
// durações, checksum inválido nas 3 reps) e é reportado como tal, não
// corrigido aqui.
//
// Uso:
//   node decode-gree.js <arquivo.hex|backup.json> [nome-do-botao]
//   node decode-gree.js <hex-do-pulso> [nome-do-botao]
// Sem nome, decodifica todos os botões do backup. O nome casa por
// comparação aparada e sem diferenciar maiúsculas/minúsculas.
const fs = require('fs');

function decodeDur(hex) {
  const buf = Buffer.from(hex, 'hex');
  const dur = [];
  for (let i = 0; i + 1 < buf.length; i += 2) dur.push(buf.readUInt16LE(i));
  return dur;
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
function fmt(by) { return by.map((x) => x.toString(16).padStart(2, '0')).join(' '); }

const MODES = ['Auto', 'Frio', 'Dry', 'Ventilar', 'Quente'];
const FANS = ['Auto', 'Baixo', 'Médio', 'Alto'];
const TRAILER = '00 00 00 a0 00 00 00 a0';

function describe(by) {
  const mode = MODES[by[0] & 0x7] || `?(${(by[0] & 0x7)})`;
  const power1 = (by[0] >> 3) & 1;
  const power2 = (by[2] >> 6) & 1;
  return {
    mode,
    power: power1 && power2 ? 'ON' : 'OFF',
    power1,
    power2,
    temp: (by[1] & 0xF) + 16,
    fan: FANS[(by[0] >> 4) & 0x3],
    turbo: (by[2] >> 4) & 1,
    luzBit5: (by[2] >> 5) & 1,
    swingAuto: (by[0] >> 6) & 1,
    swingV: by[4] & 0xF,
    cks: cksum(by),
  };
}

function showPulse(label, hex) {
  const dur = decodeDur(hex);
  if (dur.length !== 420) console.log(`  AVISO: pulso com ${dur.length} durações (esperado 420; ex.: f21 tem 422 e checksum inválido)`);
  const fr = framesOf(dur);
  console.log(`--- ${label} (${dur.length} durações)`);
  fr.forEach((by, i) => {
    const d = describe(by);
    const trailer = fmt(by) === TRAILER ? ' [trailer fixo]' : '';
    console.log(`  rep${i}: ${fmt(by)} cks=${d.cks ? 'OK' : 'FALHOU'}${trailer}`);
    if (!trailer) {
      console.log(`         modo=${d.mode} power=${d.power} (p1=${d.power1} p2=${d.power2}) temp=${d.temp}°C vent=${d.fan} turbo=${d.turbo} luz(bit5)=${d.luzBit5} swingAuto=${d.swingAuto} swingV=${d.swingV}`);
    }
  });
}

function norm(s) { return String(s || '').trim().toLowerCase(); }

function buttonsFromJson(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data.botoes)) return data.botoes;
  if (Array.isArray(data.buttons)) return data.buttons;
  if (data.compressPulse) return [data];
  return [];
}

function main() {
  const [file, nameFilter] = process.argv.slice(2);
  if (!file) {
    console.error('Uso: node decode-gree.js <arquivo.hex|backup.json> [nome-do-botao]');
    console.error('     node decode-gree.js <hex-do-pulso> [nome-do-botao]');
    process.exit(1);
  }
  let input = file;
  if (fs.existsSync(file)) input = fs.readFileSync(file, 'utf8').trim();
  if (/^[0-9a-fA-F\s]+$/.test(input) && input.replace(/\s/g, '').length >= 100) {
    showPulse(nameFilter || file, input.replace(/\s/g, ''));
    return;
  }
  let data;
  try {
    data = JSON.parse(input);
  } catch (e) {
    console.error('ERRO: não é hex de pulso nem JSON válido:', file);
    process.exit(1);
  }
  const buttons = buttonsFromJson(data);
  if (!buttons.length) { console.error('ERRO: nenhum botão com compressPulse encontrado em', file); process.exit(1); }
  const list = nameFilter
    ? buttons.filter((b) => norm(b.nome || b.keyName) === norm(nameFilter))
    : buttons;
  if (!list.length) {
    console.error(`ERRO: botão "${nameFilter}" não encontrado (${buttons.length} botões no arquivo)`);
    process.exit(1);
  }
  for (const b of list) {
    const pulse = b.compressPulse || (b.dps && b.dps['7'] ? Buffer.from(b.dps['7'], 'base64').toString('hex') : null);
    if (!pulse) { console.log(`--- ${b.nome || b.keyName}: sem compressPulse`); continue; }
    showPulse(b.nome || b.keyName, pulse);
  }
}
main();
