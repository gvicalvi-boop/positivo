// Corrige em um remoto DIY os botoes de MODO/temperatura com sensor de presenca
// ligado (byte 14 bit 0), atualizando cada um via learn.save + learningKeyJSON.
// Os botoes "Censor ... on" NAO sao tocados: eles sao o interruptor que LIGA o
// sensor de proposito. Faz backup cru (learn.get) antes e verifica depois.
// Uso: node fix-sensor-remote.js "<remoto>"
const fs = require('fs');
const { getSession, api, findRemote } = require('./lib/positivo-client');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function decodeDur(hex) {
  const buf = Buffer.from(hex, 'hex');
  const dur = [];
  for (let i = 0; i + 1 < buf.length; i += 2) dur.push(buf.readUInt16LE(i));
  return dur;
}
function frameFromDur(dur) {
  const bits = [];
  for (let i = 2; i + 1 < dur.length; i += 2) bits.push(dur[i + 1] > 700 ? 1 : 0);
  const nbytes = bits.length >= 128 ? 16 : 7;
  const bytes = [];
  for (let b = 0; b < nbytes; b++) { let v = 0; for (let j = 0; j < 8; j++) v |= bits[b * 8 + j] << j; bytes.push(v); }
  return { bits, bytes, nbytes };
}
function checksumOk(bytes) {
  if (bytes[0] !== 0x14 || bytes[1] !== 0x63) return false;
  let s = 0; for (let i = 7; i <= 14; i++) s += bytes[i];
  return ((256 - (s % 256)) % 256) === bytes[15];
}
function correctedHex(k) {
  const dur = decodeDur(k.compressPulse);
  const { bits, bytes, nbytes } = frameFromDur(dur);
  if (nbytes !== 16 || !(bytes[14] & 0x01)) return null;
  bytes[14] &= ~0x01;
  const sum = bytes.slice(7, 15).reduce((a, x) => a + x, 0);
  bytes[15] = (256 - (sum % 256)) % 256;
  const ones = dur.filter((d, i) => i > 1 && i % 2 === 1 && d > 700);
  const zeros = dur.filter((d, i) => i > 1 && i % 2 === 1 && d <= 700);
  const med = a => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
  const oneSpace = med(ones), zeroSpace = med(zeros);
  const newBits = [];
  for (let b = 0; b < 16; b++) for (let j = 0; j < 8; j++) newBits.push((bytes[b] >> j) & 1);
  for (let n = 0; n < 128; n++) if (newBits[n] !== bits[n]) dur[2 + n * 2 + 1] = newBits[n] ? oneSpace : zeroSpace;
  const outBuf = Buffer.alloc(dur.length * 2);
  dur.forEach((d, i) => outBuf.writeUInt16LE(d, i * 2));
  return outBuf.toString('hex');
}
(async () => {
  const name = process.argv[2];
  if (!name) { console.log('uso: node fix-sensor-remote.js "<remoto>"'); process.exit(1); }
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, name);
  const gw = gateway.deviceId;
  const live = await api('tuya.m.infrared.learn.get', { devId: gw, gwId: gw, subDevId: remote.devId, vender: '3' }, sid);
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const backupPath = `/home/hatch/workspace/positivo/${slug}-botoes-completo.json`;
  fs.writeFileSync(backupPath, JSON.stringify({ remoto: name, gateway: gateway.name, gatewayDeviceId: gw, remoteId: remote.devId, total: live.length, salvoEm: new Date().toISOString(), botoes: live.map(k => ({ nome: k.keyName, id: k.id, keyId: k.keyId, key: k.key, compressPulse: k.compressPulse })) }, null, 2));
  console.log('backup salvo:', backupPath, '| total:', live.length);
  const targets = [];
  for (const k of live) {
    if (/censor/i.test(k.keyName) && /on/i.test(k.keyName)) continue; // interruptor de ligar o sensor: nao tocar
    const hex = correctedHex(k);
    if (hex) targets.push({ k, hex });
  }
  console.log('botoes de modo com sensor ligado para corrigir:', targets.length, JSON.stringify(targets.map(t => t.k.keyName)));
  let ok = 0, fail = 0;
  for (const { k, hex } of targets) {
    const learningKeyJSON = JSON.stringify({ id: k.id, fid: k.keyId, pulse: hex, fname: k.keyName, fkey: k.key });
    let done = false;
    for (const action of ['tuya.m.infrared.learn.save', 'thing.m.infrared.learn.save']) {
      try {
        await api(action, { gwId: gw, learningKeyJSON, subDevId: remote.devId, vender: '3' }, sid, '1.0');
        console.log('OK', '-', k.keyName.trim());
        done = true; break;
      } catch (e) { console.log(action, '->', e.message); }
    }
    done ? ok++ : fail++;
    await sleep(300);
  }
  console.log(`corrigidos: ${ok} | falharam: ${fail}`);
  // verificação
  const after = await api('tuya.m.infrared.learn.get', { devId: gw, gwId: gw, subDevId: remote.devId, vender: '3' }, sid);
  let on = 0, off = 0, bad = 0;
  for (const b of after) {
    const { bytes, nbytes } = frameFromDur(decodeDur(b.compressPulse));
    if (nbytes !== 16) continue;
    if (!checksumOk(bytes)) { bad++; continue; }
    if (bytes[14] & 1) on++; else off++;
  }
  console.log(`verificacao: total ${after.length} | sensor ON: ${on} | sensor OFF: ${off} | checksum invalido: ${bad}`);
})();
