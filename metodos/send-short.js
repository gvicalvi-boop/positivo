#!/usr/bin/env node
// Envia um frame CURTO Fujitsu (7 bytes: 14 63 00 10 10 CMD ~CMD) via remoto
// aprendido — comando "muda so isto", sem tocar em temp/modo/fan.
// Usa um botao curto ja capturado como template de timings e so troca os bits.
// Uso: node metodos/send-short.js [cmdHex=6D] [remoto="fujitsu quarto"]
//   conhecidos: 02=off 09=econo 39=powerful 6C=step-vert 6D=swing-vert
//               79=step-horiz 7A=swing-horiz
require('dotenv').config();
const { getSession, api, findRemote, sendDps } = require('../lib/positivo-client');
const { decodePulse, pulseToBytes, patchPulseBits, fujitsuShortFrame } = require('../lib/ir-pulse');

const KNOWN = { '02': 'off', '09': 'econo', '39': 'powerful', '6C': 'step-vert', '6D': 'swing-vert', '79': 'step-horiz', '7A': 'swing-horiz' };
const hex = (b) => b.toString(16).padStart(2, '0');

async function main() {
  const cmd = parseInt(process.argv[2] || '6D', 16);
  const remoteName = process.argv[3] || 'fujitsu quarto';
  const frame = fujitsuShortFrame(cmd);
  console.log(`frame alvo : ${frame.map(hex).join(' ')} (${KNOWN[hex(frame[5]).toUpperCase()] || 'desconhecido'})`);

  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, remoteName);
  console.log(`remoto     : ${remote.name.trim()} via ${gateway.name}`);

  const keys = await api('tuya.m.infrared.learn.get', { devId: gateway.deviceId, gwId: gateway.deviceId, subDevId: remote.devId, vender: '3' }, sid);

  let tmpl = null;
  for (const k of keys) {
    const dur = decodePulse(k.compressPulse);
    const bytes = pulseToBytes(dur);
    if (bytes.length === 7 && bytes[0] === 0x14 && bytes[1] === 0x63) { tmpl = { k, dur, bytes }; break; }
  }
  if (!tmpl) throw new Error('nenhum botao curto Fujitsu no remoto pra servir de template');
  console.log(`template   : "${(tmpl.k.keyName || '').trim()}" = ${tmpl.bytes.map(hex).join(' ')}`);

  const dur = patchPulseBits(tmpl.dur, frame);
  const out = Buffer.alloc(dur.length * 2);
  dur.forEach((d, i) => out.writeUInt16LE(Math.round(d), i * 2));
  await sendDps(sid, remote.devId, gateway.deviceId, { 1: 'study_key', 3: '', 7: out.toString('base64') });
  console.log('OK — comando enviado. Ouve o beep / olha a aleta.');
}

main().catch((e) => { console.error('ERRO', e.message); process.exit(1); });
