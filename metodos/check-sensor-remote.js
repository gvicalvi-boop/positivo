// Verifica o bit do sensor de presença (byte 14, bit 0 do quadro de 16 bytes)
// em todos os botões aprendidos de um remoto DIY. Uso: node check-sensor-remote.js "<remoto>"
const { getSession, api, findRemote } = require('./lib/positivo-client');
function decodeFrame(hex) {
  const buf = Buffer.from(hex, 'hex');
  const durs = [];
  for (let i = 0; i + 1 < buf.length; i += 2) durs.push(buf.readUInt16LE(i));
  // encontra o header (mark ~3313, space ~1637) e decodifica bits LSB-first por byte
  let idx = 0;
  while (idx < durs.length - 1 && !(durs[idx] > 2500 && durs[idx + 1] > 1200)) idx++;
  if (idx >= durs.length - 1) return null;
  idx += 2;
  const bits = [];
  while (idx + 1 < durs.length && bits.length < 128) {
    const mark = durs[idx], space = durs[idx + 1];
    if (mark < 200) break;
    bits.push(space > 700 ? 1 : 0);
    idx += 2;
  }
  if (bits.length < 128) return null;
  const bytes = [];
  for (let b = 0; b < 16; b++) {
    let v = 0;
    for (let i = 0; i < 8; i++) v |= bits[b * 8 + i] << i;
    bytes.push(v);
  }
  return bytes;
}
function checksumOk(f) {
  if (!f || f[0] !== 0x14 || f[1] !== 0x63) return false;
  let s = 0; for (let i = 7; i <= 14; i++) s += f[i];
  return ((256 - (s % 256)) % 256) === f[15];
}
(async () => {
  const name = process.argv[2];
  if (!name) { console.log('uso: node check-sensor-remote.js "<remoto>"'); process.exit(1); }
  const sid = await getSession({ quiet: true });
  const { gateway: gw, remote } = await findRemote(sid, name);
  const res = await api('tuya.m.infrared.learn.get', { devId: gw.deviceId, gwId: gw.deviceId, subDevId: remote.devId, vender: '3' }, sid);
  const buttons = Array.isArray(res) ? res : (res.data || []);
  let on = [], off = [], short = [], bad = [];
  for (const b of buttons) {
    const f = decodeFrame(b.compressPulse);
    if (!f) { short.push(b.keyName); continue; }
    if (!checksumOk(f)) { bad.push(b.keyName); continue; }
    if (f.length === 16 && f[5] === 0xfe) {
      if (f[14] & 1) on.push(b.keyName); else off.push(b.keyName);
    } else short.push(b.keyName);
  }
  console.log(`remoto: ${remote.name || name} | gateway: ${gw.name} | total: ${buttons.length}`);
  console.log(`sensor ON: ${on.length} | sensor OFF: ${off.length} | curtos/sem bit: ${short.length} | checksum invalido: ${bad.length}`);
  if (on.length) console.log('ON:', JSON.stringify(on));
  if (bad.length) console.log('CHECKSUM INVALIDO:', JSON.stringify(bad));
})();
