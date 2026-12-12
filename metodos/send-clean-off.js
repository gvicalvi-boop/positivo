const { getSession, api, findRemote, sendDps } = require('./lib/positivo-client');
(async () => {
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, 'fujitsu quarto');
  const keys = await api('tuya.m.infrared.learn.get', { devId: gateway.deviceId, gwId: gateway.deviceId, subDevId: remote.devId, vender: '3' }, sid);
  const btn = keys.find(k => k.keyName.trim().toLowerCase() === 'desligar');
  const buf = Buffer.from(btn.compressPulse, 'hex');
  const dur = [];
  for (let i = 0; i + 1 < buf.length; i += 2) dur.push(buf.readUInt16LE(i));
  const bits = [];
  for (let i = 2; i + 1 < dur.length; i += 2) bits.push(dur[i+1] > 700 ? 1 : 0);
  const bytes = [];
  for (let b = 0; b < 16; b++) { let v = 0; for (let j = 0; j < 8; j++) v |= bits[b*8+j] << j; bytes.push(v); }
  console.log('quadro Desligar:', Buffer.from(bytes).toString('hex'), '| byte8 power bit:', bytes[8] & 1, '| byte9 clean:', (bytes[9]>>3)&1);
  bytes[9] |= 0x08;
  const sum = bytes.slice(7, 15).reduce((a, x) => a + x, 0);
  bytes[15] = (256 - (sum % 256)) % 256;
  console.log('quadro novo     :', Buffer.from(bytes).toString('hex'));
  const ones = dur.filter((d, i) => i > 1 && i % 2 === 1 && d > 700);
  const zeros = dur.filter((d, i) => i > 1 && i % 2 === 1 && d <= 700);
  const med = a => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
  const oneSpace = med(ones), zeroSpace = med(zeros);
  const newBits = [];
  for (let b = 0; b < 16; b++) for (let j = 0; j < 8; j++) newBits.push((bytes[b] >> j) & 1);
  let changed = 0;
  for (let n = 0; n < 128; n++) {
    if (newBits[n] !== bits[n]) { dur[2 + n*2 + 1] = newBits[n] ? oneSpace : zeroSpace; changed++; }
  }
  console.log('bits alterados:', changed);
  const out = Buffer.alloc(dur.length * 2);
  dur.forEach((d, i) => out.writeUInt16LE(d, i * 2));
  await sendDps(sid, remote.devId, gateway.deviceId, { 1: 'study_key', 3: '', 7: out.toString('base64') });
  console.log('OK comando clean (com ar desligado) enviado via fujitsu quarto');
})();
