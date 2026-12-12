const { getSession, api, findRemote, sendDps } = require('./lib/positivo-client');
(async () => {
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, 'fujitsu quarto');
  const rec = await api('tuya.m.infrared.record.get', { devId: remote.devId, gwId: remote.devId, subDevId: remote.devId, vender: '3' }, sid);
  const keys = await api('tuya.m.infrared.learn.get', { devId: gateway.deviceId, gwId: gateway.deviceId, subDevId: remote.devId, vender: '3' }, sid);
  const btn = keys.find(k => k.keyName.trim().toLowerCase() === 'auto 21');
  const buf = Buffer.from(btn.compressPulse, 'hex');
  const dur = [];
  for (let i = 0; i + 1 < buf.length; i += 2) dur.push(buf.readUInt16LE(i));
  // decodifica quadro LSB-first
  const bits = [];
  for (let i = 2; i + 1 < dur.length; i += 2) bits.push(dur[i+1] > 700 ? 1 : 0);
  const bytes = [];
  for (let b = 0; b < 16; b++) { let v = 0; for (let j = 0; j < 8; j++) v |= bits[b*8+j] << j; bytes.push(v); }
  console.log('quadro original:', Buffer.from(bytes).toString('hex'), '| byte9 (modo/clean):', '0x'+bytes[9].toString(16), '| clean:', (bytes[9]>>3)&1);
  // liga clean: byte 9 bit 3
  bytes[9] |= 0x08;
  const sum = bytes.slice(7, 15).reduce((a, x) => a + x, 0);
  bytes[15] = (256 - (sum % 256)) % 256;
  console.log('quadro novo    :', Buffer.from(bytes).toString('hex'), '| checksum:', '0x'+bytes[15].toString(16));
  // reconstroi bits e ajusta apenas os espacos dos bits que mudaram
  const ones = dur.filter((d, i) => i > 1 && i % 2 === 1 && d > 700);
  const zeros = dur.filter((d, i) => i > 1 && i % 2 === 1 && d <= 700);
  const med = a => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
  const oneSpace = med(ones), zeroSpace = med(zeros);
  console.log('espaco 1:', oneSpace, 'espaco 0:', zeroSpace);
  const newBits = [];
  for (let b = 0; b < 16; b++) for (let j = 0; j < 8; j++) newBits.push((bytes[b] >> j) & 1);
  let changed = 0;
  for (let n = 0; n < 128; n++) {
    if (newBits[n] !== bits[n]) {
      dur[2 + n*2 + 1] = newBits[n] ? oneSpace : zeroSpace;
      changed++;
      console.log('bit', n, 'mudou', bits[n], '->', newBits[n]);
    }
  }
  console.log('bits alterados:', changed);
  const out = Buffer.alloc(dur.length * 2);
  dur.forEach((d, i) => out.writeUInt16LE(d, i * 2));
  const dps = { 1: 'study_key', 3: '', 7: out.toString('base64') };
  await sendDps(sid, remote.devId, gateway.deviceId, dps);
  console.log('OK comando clean enviado via fujitsu quarto');
})();
