const { getSession, api, findRemote } = require('./lib/positivo-client');
function decodeFrame(hex) {
  const buf = Buffer.from(hex, 'hex');
  const dur = [];
  for (let i = 0; i + 1 < buf.length; i += 2) dur.push(buf.readUInt16LE(i));
  const bits = [];
  for (let i = 2; i + 1 < dur.length; i += 2) bits.push(dur[i+1] > 700 ? 1 : 0);
  if (bits.length < 56) return null;
  const nbytes = bits.length >= 128 ? 16 : 7;
  const bytes = [];
  for (let b = 0; b < nbytes; b++) { let v = 0; for (let j = 0; j < 8; j++) v |= bits[b*8+j] << j; bytes.push(v); }
  let ok = false;
  if (nbytes === 16) {
    const sum = bytes.slice(7, 15).reduce((a, x) => a + x, 0);
    ok = bytes[15] === (256 - (sum % 256)) % 256 && bytes[0] === 0x14 && bytes[5] === 0xfe;
  } else ok = bytes[0] === 0x14;
  return { bytes, nbytes, ok };
}
(async () => {
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, 'fujitsu quarto');
  const keys = await api('tuya.m.infrared.learn.get', { devId: gateway.deviceId, gwId: gateway.deviceId, subDevId: remote.devId, vender: '3' }, sid);
  const on = [], off = [], short = [], bad = [];
  for (const k of keys) {
    const name = k.keyName.trim();
    const d = decodeFrame(k.compressPulse);
    if (!d || !d.ok) { bad.push(name); continue; }
    if (d.nbytes === 7) { short.push(name); continue; }
    if (d.bytes[14] & 0x01) on.push(name); else off.push(name);
  }
  console.log('total:', keys.length, '| sensor ON:', on.length, '| sensor OFF:', off.length, '| comando curto (sem sensor):', short.length, '| falha decode:', bad.length);
  console.log('ON:', on.join(', '));
  console.log('OFF:', off.join(', '));
  if (short.length) console.log('CURTO:', short.join(', '));
  if (bad.length) console.log('FALHA:', bad.join(', '));
})();
