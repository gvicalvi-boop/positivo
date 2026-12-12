const { getSession, api, findRemote } = require('./lib/positivo-client');
function decodeFrame(hex) {
  const bytes = Buffer.from(hex, 'hex');
  const durs = []; for (let i = 0; i + 1 < bytes.length; i += 2) durs.push(bytes.readUInt16LE(i));
  const bits = [];
  for (let i = 2; i + 1 < durs.length; i += 2) bits.push(durs[i + 1] > 700 ? 1 : 0);
  if (bits.length < 128) return null;
  const frame = [];
  for (let b = 0; b < 16; b++) { let v = 0; for (let j = 0; j < 8; j++) v |= bits[b * 8 + j] << j; frame.push(v); }
  return frame;
}
(async () => {
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, 'fujitsu quarto - copia');
  const keys = await api('tuya.m.infrared.learn.get', { devId: gateway.deviceId, gwId: gateway.deviceId, subDevId: remote.devId, vender: '3' }, sid);
  let on = 0, off = 0, short = 0, badSum = 0;
  const onNames = [];
  for (const k of keys) {
    const f = decodeFrame(k.compressPulse);
    if (!f) { short++; continue; }
    const sum = f.slice(7, 15).reduce((a, b) => a + b, 0);
    if (((256 - (sum % 256)) % 256) !== f[15]) badSum++;
    if (f[14] & 1) { on++; onNames.push(k.keyName.trim()); } else off++;
  }
  console.log(`copia: total ${keys.length} | sensor LIGADO: ${on} | sensor DESLIGADO: ${off} | curtos: ${short} | checksum invalido: ${badSum}`);
  if (onNames.length) console.log('ainda ligados:', onNames.join(', '));
})();
