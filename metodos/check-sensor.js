const { getSession, api, findRemote } = require('./lib/positivo-client');
function decodeFrame(hex) {
  const buf = Buffer.from(hex, 'hex');
  const dur = [];
  for (let i = 0; i + 1 < buf.length; i += 2) dur.push(buf.readUInt16LE(i));
  const bits = [];
  for (let i = 2; i + 1 < dur.length; i += 2) bits.push(dur[i+1] > 700 ? 1 : 0);
  if (bits.length < 56) return null;
  const bytes = [];
  const nbytes = bits.length >= 128 ? 16 : 7;
  for (let b = 0; b < nbytes; b++) { let v = 0; for (let j = 0; j < 8; j++) v |= bits[b*8+j] << j; bytes.push(v); }
  // valida checksum
  let ok = false;
  if (nbytes === 16) {
    const sum = bytes.slice(7, 15).reduce((a, x) => a + x, 0);
    ok = bytes[15] === (256 - (sum % 256)) % 256 && bytes[0] === 0x14 && bytes[5] === 0xfe;
  } else {
    ok = bytes[0] === 0x14 && bytes[5] !== 0xfe;
  }
  return { bytes, nbytes, ok };
}
(async () => {
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, 'fujitsu quarto');
  const keys = await api('tuya.m.infrared.learn.get', { devId: gateway.deviceId, gwId: gateway.deviceId, subDevId: remote.devId, vender: '3' }, sid);
  const dec = {};
  for (const k of keys) {
    const name = k.keyName.trim();
    const d = decodeFrame(k.compressPulse);
    if (d) dec[name.toLowerCase()] = { name, ...d };
  }
  // acha o bit do sensor comparando on/off
  const pairs = [['censor a  off','censor a on'], ['censor f off','censor f on'], ['censor q  off','censor q on']];
  const norm = s => s.replace(/\s+/g, ' ').trim().toLowerCase();
  const byNorm = {};
  for (const k of Object.values(dec)) byNorm[norm(k.name)] = k;
  for (const [a, b] of pairs) {
    const A = byNorm[norm(a)], B = byNorm[norm(b)];
    if (!A || !B) { console.log(a, 'vs', b, ': nao achei'); continue; }
    const diffs = [];
    for (let i = 0; i < 16; i++) if (A.bytes[i] !== B.bytes[i]) diffs.push(`byte${i}: ${A.bytes[i].toString(16)} -> ${B.bytes[i].toString(16)}`);
    console.log(`${a} (ok:${A.ok}) vs ${b} (ok:${B.ok}):`, diffs.join(' | ') || 'quadros identicos');
  }
  console.log('---');
  // mostra byte9 e byte14 de botoes principais
  const show = ['auto 21','auto 18','auto 30','af21','aq21','am21','ab21','poderoso','sleep','ventilar','desumidificar','quente 10'];
  for (const s of show) {
    const d = byNorm[norm(s)];
    if (!d) { console.log(s, ': nao achei'); continue; }
    console.log(`${d.name} | ${d.nbytes} bytes | ok:${d.ok} | quadro: ${Buffer.from(d.bytes).toString('hex')}`);
  }
})();
