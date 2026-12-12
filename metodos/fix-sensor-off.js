const fs = require('fs');
const { getSession, api, findRemote } = require('./lib/positivo-client');
function decodeDur(hex) {
  const buf = Buffer.from(hex, 'hex');
  const dur = [];
  for (let i = 0; i + 1 < buf.length; i += 2) dur.push(buf.readUInt16LE(i));
  return dur;
}
function frameFromDur(dur) {
  const bits = [];
  for (let i = 2; i + 1 < dur.length; i += 2) bits.push(dur[i+1] > 700 ? 1 : 0);
  const nbytes = bits.length >= 128 ? 16 : 7;
  const bytes = [];
  for (let b = 0; b < nbytes; b++) { let v = 0; for (let j = 0; j < 8; j++) v |= bits[b*8+j] << j; bytes.push(v); }
  return { bits, bytes, nbytes };
}
(async () => {
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, 'fujitsu quarto');
  const keys = await api('tuya.m.infrared.learn.get', { devId: gateway.deviceId, gwId: gateway.deviceId, subDevId: remote.devId, vender: '3' }, sid);
  const out = { remoto: 'fujitsu quarto', gateway: gateway.name, gatewayDeviceId: gateway.deviceId, remoteId: remote.devId,
    total: keys.length, salvoEm: new Date().toISOString(),
    observacao: 'Versao corrigida: sensor de presenca (byte 14 bit 0) desligado em todos os botoes de estado. Os botoes no app Positivo nao foram alterados; use este arquivo com send-from-backup.js.',
    botoes: [] };
  let corrigidos = 0, jaOff = 0, curtos = 0;
  for (const k of keys) {
    const dur = decodeDur(k.compressPulse);
    const { bits, bytes, nbytes } = frameFromDur(dur);
    let corrigido = false;
    if (nbytes === 16 && (bytes[14] & 0x01)) {
      bytes[14] &= ~0x01;
      const sum = bytes.slice(7, 15).reduce((a, x) => a + x, 0);
      bytes[15] = (256 - (sum % 256)) % 256;
      const ones = dur.filter((d, i) => i > 1 && i % 2 === 1 && d > 700);
      const zeros = dur.filter((d, i) => i > 1 && i % 2 === 1 && d <= 700);
      const med = a => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
      const oneSpace = med(ones), zeroSpace = med(zeros);
      const newBits = [];
      for (let b = 0; b < 16; b++) for (let j = 0; j < 8; j++) newBits.push((bytes[b] >> j) & 1);
      for (let n = 0; n < 128; n++) if (newBits[n] !== bits[n]) dur[2 + n*2 + 1] = newBits[n] ? oneSpace : zeroSpace;
      corrigido = true; corrigidos++;
    } else if (nbytes === 16) jaOff++;
    else curtos++;
    const outBuf = Buffer.alloc(dur.length * 2);
    dur.forEach((d, i) => outBuf.writeUInt16LE(d, i * 2));
    out.botoes.push({ nome: k.keyName, aprendido: true, sensorCorrigido: corrigido, dps: { 1: 'study_key', 3: '', 7: outBuf.toString('base64') } });
  }
  const path = '/home/hatch/workspace/positivo/fujitsu-quarto-botoes-sensor-off.json';
  fs.writeFileSync(path, JSON.stringify(out, null, 2));
  console.log('salvo:', path, '| total:', keys.length, '| corrigidos:', corrigidos, '| ja estavam off:', jaOff, '| curtos:', curtos);
})();
