const { getSession, api, findRemote } = require('./lib/positivo-client');
(async () => {
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, 'fujitsu quarto');
  console.log('gateway:', gateway.name, gateway.deviceId, '| remote:', remote.name, remote.devId);
  const rec = await api('tuya.m.infrared.record.get', { devId: remote.devId, gwId: remote.devId, subDevId: remote.devId, vender: '3' }, sid);
  console.log('record ok, study:', JSON.parse(rec.exts).study);
  const keys = await api('tuya.m.infrared.learn.get', { devId: gateway.deviceId, gwId: gateway.deviceId, subDevId: remote.devId, vender: '3' }, sid);
  const btn = keys.find(k => k.keyName.trim().toLowerCase() === 'auto 21');
  console.log('botao auto 21 achado, compressPulse len:', btn.compressPulse.length);
  const buf = Buffer.from(btn.compressPulse, 'hex');
  const dur = [];
  for (let i = 0; i + 1 < buf.length; i += 2) dur.push(buf.readUInt16LE(i));
  console.log('duracoes:', dur.length, 'primeiras:', dur.slice(0, 8).join(','), 'ultimas:', dur.slice(-4).join(','));
  const bits = [];
  for (let i = 2; i + 1 < dur.length; i += 2) bits.push(dur[i+1] > 700 ? 1 : 0);
  console.log('total bits:', bits.length);
  for (const order of ['msb','lsb']) {
    const bytes = [];
    for (let b = 0; b < Math.floor(bits.length / 8); b++) {
      let v = 0;
      for (let j = 0; j < 8; j++) {
        const bit = bits[b*8+j];
        if (order === 'msb') v |= bit << (7-j); else v |= bit << j;
      }
      bytes.push(v);
    }
    const hex = Buffer.from(bytes).toString('hex');
    const sum = bytes.slice(7, 15).reduce((a, x) => a + x, 0);
    console.log(order, ':', hex, '| checksum byte:', bytes[15], 'esperado (256-sum%256)%256:', (256 - (sum % 256)) % 256);
  }
})();
