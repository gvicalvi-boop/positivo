// Codec do compressPulse Tuya: timings em µs little-endian uint16.
// Testado nos backups Fujitsu — header 3300/1650, bit ~450, 1=~1200, 0=~450, LSB.

function decodePulse(hex) {
  const raw = Buffer.isBuffer(hex) ? hex : Buffer.from(hex, 'hex');
  const t = [];
  for (let i = 0; i + 1 < raw.length; i += 2) t.push(raw.readUInt16LE(i));
  return t;
}

function encodePulse(timings) {
  const raw = Buffer.alloc(timings.length * 2);
  timings.forEach((t, i) => raw.writeUInt16LE(Math.round(t), i * 2));
  return raw.toString('hex');
}

// Extrai os bytes de um frame a partir dos timings (pula header mark/space).
function pulseToBytes(timings, { mark = 450, oneSpace = 800 } = {}) {
  const bits = [];
  for (let i = 2; i + 1 < timings.length; i += 2) bits.push(timings[i + 1] > oneSpace ? 1 : 0);
  const bytes = [];
  for (let i = 0; i + 7 < bits.length; i += 8) {
    let b = 0;
    for (let k = 0; k < 8; k++) b |= bits[i + k] << k;
    bytes.push(b);
  }
  return bytes;
}

// Gera timings de um frame de bytes (protocolo Fujitsu: LSB-first por byte).
function bytesToPulse(bytes, { hdrMark = 3300, hdrSpace = 1650, mark = 450, one = 1200, zero = 450, trailerGap = 30000 } = {}) {
  const t = [hdrMark, hdrSpace];
  for (const b of bytes) {
    for (let k = 0; k < 8; k++) t.push(mark, (b >> k) & 1 ? one : zero);
  }
  t.push(mark, trailerGap);
  return t;
}

// Frame curto Fujitsu: 14 63 00 10 10 CMD ~CMD
//   conhecidos: 02=off, 09=econo, 39=powerful, 6C=step-vert, 6D=swing-vert,
//               79=step-horiz, 7A=swing-horiz  (test-run: a confirmar por aprendizado)
function fujitsuShortFrame(cmd, devId = 0x00) {
  return [0x14, 0x63, devId, 0x10, 0x10, cmd, ~cmd & 0xff];
}

// Frame longo Fujitsu (16 bytes): 14 63 00 10 10 fe 09 30 [B8..B14] [chk]
//   B8: power(bit0) | fahrenheit(bit1) | temp((°C-16)*4 << 2)
//   B9: mode(bits0-2: 0=auto 1=cool 2=dry 3=fan 4=heat) | clean(bit3) | timerType(bits4-5: 0=off 1=sleep 2=normal)
//   B10: fan(bits0-2: 0=auto 1=high 2=med 3=low 4=quiet) | swing(bits4-5)
//   B11-13: LE24 = offTimer(11 bits, min) | offEn(bit11) | onTimer(11) | onEn(bit23)
//   B14: filter/quiet (0x20 nos capturados)
//   checksum: soma bytes 8..15 ≡ 0xD0 (mod 256)
const FUJITSU_MODES = { auto: 0, cool: 1, dry: 2, fan: 3, heat: 4 };
const FUJITSU_FANS = { auto: 0, high: 1, med: 2, low: 3, quiet: 4 };

function fujitsuLongFrame({ power = 1, temp = 20, mode = 0, timerType = 0, fan = 0, swing = 1, offMin = 0, onMin = 0, b14 = 0x20 } = {}) {
  const b = [0x14, 0x63, 0x00, 0x10, 0x10, 0xfe, 0x09, 0x30, 0, 0, 0, 0, 0, 0, 0, 0];
  b[8] = (power ? 1 : 0) | ((Math.round((temp - 16) * 4) & 0x3f) << 2);
  b[9] = (mode & 7) | ((timerType & 3) << 4);
  b[10] = (fan & 7) | ((swing & 3) << 4);
  const t24 = (Math.min(offMin, 2047) & 0x7ff) | (offMin > 0 ? 1 << 11 : 0) |
    ((Math.min(onMin, 2047) & 0x7ff) << 12) | (onMin > 0 ? 1 << 23 : 0);
  b[11] = t24 & 0xff; b[12] = (t24 >> 8) & 0xff; b[13] = (t24 >> 16) & 0xff;
  b[14] = b14;
  b[15] = (0xd0 - (b.slice(8, 15).reduce((a, x) => a + x, 0) % 256) + 256) % 256;
  return b;
}

// Reescreve os bits de um pulse-template com novos bytes, usando a mediana dos
// tempos de 0/1 do próprio template (preserva jitter/timings específicos do remoto).
function patchPulseBits(timings, bytes) {
  const dur = timings.slice();
  const bits = [];
  for (let i = 2; i + 1 < dur.length; i += 2) bits.push(dur[i + 1] > 700 ? 1 : 0);
  const spaces = v => dur.filter((d, j) => j > 1 && j % 2 === 1 && (d > 700) === !!v);
  const med = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
  const oneSpace = med(spaces(1)), zeroSpace = med(spaces(0));
  const newBits = [];
  for (const b of bytes) for (let j = 0; j < 8; j++) newBits.push((b >> j) & 1);
  for (let n = 0; n < newBits.length; n++) if (newBits[n] !== bits[n]) dur[3 + n * 2] = newBits[n] ? oneSpace : zeroSpace;
  return dur;
}

// Interpreta um frame longo Fujitsu (bytes 8..15) em campos legíveis.
function fujitsuParseLong(b) {
  const t24 = b[11] | (b[12] << 8) | (b[13] << 16);
  return {
    power: b[8] & 1, temp: ((b[8] >> 2) & 0x3f) / 4 + 16,
    mode: b[9] & 7, timerType: (b[9] >> 4) & 3,
    fan: b[10] & 7, swing: (b[10] >> 4) & 3,
    offMin: t24 & 0x7ff, offEn: (t24 >> 11) & 1,
    onMin: (t24 >> 12) & 0x7ff, onEn: (t24 >> 23) & 1, b14: b[14],
  };
}

// ── TCL112 (Tcl especiais) ──────────────────────────
// Cada comando = 2 frames de 14 bytes LSB-first (mark~500, 1=~1100, 0=~340,
// header ~3100/1600): primeiro broadcast de estado (b3=0x02), depois comando
// (b3=0x01). O frame e o ESTADO COMPLETO do ar — qualquer botao e um preset.
//   B0-2: 23 CB 26     B3: 02=broadcast / 01=comando
//   B4: 0x00           B5: mode(0-3) | fan(4-6) | display off(bit6)
//                        mode: 0=off, 4=normal | fan: 2=low
//   B6: 0x03 | turbo=bit6 | quiet=bit2?
//   B7: temp = 31 - °C (0x1F - T)
//   B8: swing/aleta flags (0x3d padrao; 0x38/0x3a variantes capturadas)
//   B9-11: 0x00        B12: 0x80      B13: checksum = sum(B0..B12) & 0xFF
// Broadcast (b3=2): ecoa o estado ANTERIOR do remoto — nao derivavel do comando
// (capturas variam: B5 0x40/0x60, B6 0x20/0x40/0xC0). O ar obedece so o frame
// de comando; geramos um bcast valido espelhando o estado-alvo.
const TCL_MODES = { off: 0, normal: 4 };
const TCL_FANS = { low: 2 };

function tclChecksum(b) {
  return b.slice(0, 13).reduce((a, x) => a + x, 0) & 0xff;
}

// Gera os 2 frames TCL112. opts: {power, temp, fan, displayOff, turbo, swing}
function tclFrames({ power = 1, temp = 20, fan = 2, displayOff = false, turbo = false, swing = 0x3d } = {}) {
  const cmd = [0x23, 0xcb, 0x26, 0x01, 0x00,
    (power ? TCL_MODES.normal : TCL_MODES.off) | ((fan & 7) << 4) | (displayOff ? 0x40 : 0),
    0x03 | (turbo ? 0x40 : 0),
    (0x1f - Math.min(Math.max(temp, 16), 31)) & 0x1f,
    swing, 0, 0, 0, 0x80, 0];
  cmd[13] = tclChecksum(cmd);
  const bcast = [0x23, 0xcb, 0x26, 0x02, 0x00,
    0x40 | (displayOff ? 0x20 : 0),
    turbo ? 0xc0 : displayOff ? 0x40 : 0x20,
    0x08, 0x83, 0, 0, 0, 0, 0];
  bcast[13] = tclChecksum(bcast);
  return [bcast, cmd];
}

// Interpreta um frame TCL (14 bytes) em campos legiveis.
function tclParse(b) {
  return {
    kind: b[3] === 0x01 ? 'cmd' : b[3] === 0x02 ? 'bcast' : b[3],
    power: (b[5] & 0x0f) !== 0,
    mode: b[5] & 0x0f, fan: (b[5] >> 4) & 7,
    displayOff: !!(b[5] & 0x40),
    turbo: !!(b[6] & 0x40),
    temp: b[3] === 0x01 ? 31 - (b[7] & 0x1f) : null,
    swing: b[8],
  };
}

// Timings TCL112: mesma estrutura do bytesToPulse com constantes TCL.
function tclToPulse(frames) {
  const t = [];
  for (const frame of frames) {
    t.push(3100, 1600);
    for (const b of frame) for (let k = 0; k < 8; k++) t.push(500, (b >> k) & 1 ? 1100 : 340);
    t.push(500, 30000);
  }
  return t;
}

module.exports = { decodePulse, encodePulse, pulseToBytes, bytesToPulse, fujitsuShortFrame, fujitsuLongFrame, fujitsuParseLong, patchPulseBits, FUJITSU_MODES, FUJITSU_FANS, tclFrames, tclParse, tclChecksum, tclToPulse, TCL_MODES, TCL_FANS };
