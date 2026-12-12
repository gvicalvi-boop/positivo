#!/usr/bin/env node
// Desligar ar da sala. Uso: node ac-sala-off.js
require('dotenv').config();
const { getSession, listDevices, listRemotes, getIrButtons, sendIrButton } = require('./lib/positivo-client');

async function main() {
  const sid = await getSession({ quiet: true });
  const devices = await listDevices(sid);
  const gateways = devices.filter(d => d.productId === 'lwpag3bu0faaowlj');
  let target = null;
  for (const gw of gateways) {
    const remotes = await listRemotes(sid, gw.deviceId);
    const r = remotes.find(x => (x.name || '').toLowerCase().includes('ar condicionado sala'));
    if (r) { target = { gw, remote: r }; break; }
  }
  if (!target) throw new Error('Remoto "Ar Condicionado sala" nao encontrado em nenhum gateway');
  const buttons = await getIrButtons(sid, target.gw.deviceId, target.remote.devId);
  const btn = await sendIrButton(sid, target.gw.deviceId, target.remote.devId, 'power off', buttons);
  console.log(`OK comando enviado: ${btn.name} via ${target.gw.name} -> ${target.remote.name}`);
}

main().catch((err) => { console.error('ERRO', err.message); process.exit(1); });
