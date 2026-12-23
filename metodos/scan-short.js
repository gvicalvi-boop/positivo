#!/usr/bin/env node
// Varre os 256 comandos do frame curto Fujitsu (14 63 00 10 10 CMD ~CMD)
// logando a hora de cada envio — o ar apita nos que reconhece.
// O comando 02 (off) vai por ultimo pra nao desligar o ar no meio do scan.
// Uso: node metodos/scan-short.js [remoto="fujitsu quarto"]
require('dotenv').config();
const { getSession, api, findRemote, sendDps } = require('../lib/positivo-client');
const { decodePulse, pulseToBytes, patchPulseBits, fujitsuShortFrame } = require('../lib/ir-pulse');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex = (b) => b.toString(16).padStart(2, '0');
const ts = () => new Date().toLocaleTimeString('pt-BR', { hour12: false }) + '.' + String(Date.now() % 1000).padStart(3, '0');

async function main() {
  const remoteName = process.argv[2] || 'fujitsu quarto';
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, remoteName);
  const keys = await api('tuya.m.infrared.learn.get', { devId: gateway.deviceId, gwId: gateway.deviceId, subDevId: remote.devId, vender: '3' }, sid);

  let tmpl;
  for (const k of keys) {
    const dur = decodePulse(k.compressPulse);
    const bytes = pulseToBytes(dur);
    if (bytes.length === 7 && bytes[0] === 0x14 && bytes[1] === 0x63) { tmpl = dur; break; }
  }
  if (!tmpl) throw new Error('sem botao curto Fujitsu de template');
  console.log(`remoto: ${remote.name.trim()} | inicio ${ts()}`);
  console.log('controles conhecidos dentro do scan: 09=econo 39=powerful 6C=step | 02=off vai por ultimo');

  const order = [...Array(256).keys()].filter((c) => c !== 0x02).concat(0x02);
  for (const cmd of order) {
    const dur = patchPulseBits(tmpl, fujitsuShortFrame(cmd));
    const out = Buffer.alloc(dur.length * 2);
    dur.forEach((d, i) => out.writeUInt16LE(Math.round(d), i * 2));
    console.log(`${ts()}  CMD ${hex(cmd)}`);
    try {
      await sendDps(sid, remote.devId, gateway.deviceId, { 1: 'study_key', 3: '', 7: out.toString('base64') });
    } catch (e) {
      console.log(`${ts()}  CMD ${hex(cmd)} FALHOU: ${e.message}`);
    }
    await sleep(1500);
  }
  console.log(`fim ${ts()}`);
}

main().catch((e) => { console.error('ERRO', e.message); process.exit(1); });
