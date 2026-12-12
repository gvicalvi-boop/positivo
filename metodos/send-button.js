#!/usr/bin/env node
// Enviar botao de um remoto. Uso: node send-button.js "Fujitsu quarto" "auto 21"
require('dotenv').config();
const { getSession, listDevices, listRemotes, getIrButtons, sendIrButton } = require('./lib/positivo-client');

async function main() {
  const remoteName = process.argv[2];
  const buttonName = process.argv[3];
  if (!remoteName || !buttonName) throw new Error('Uso: node send-button.js "<remoto>" "<botao>"');
  const sid = await getSession({ quiet: true });
  const devices = await listDevices(sid);
  const gateways = devices.filter(d => d.productId === 'lwpag3bu0faaowlj');
  let target = null;
  for (const gw of gateways) {
    const remotes = await listRemotes(sid, gw.deviceId);
    const r = remotes.find(x => (x.name || '').trim().toLowerCase() === remoteName.trim().toLowerCase() || (x.name || '').toLowerCase().includes(remoteName.trim().toLowerCase()));
    if (r) { target = { gw, remote: r }; break; }
  }
  if (!target) throw new Error(`Remoto "${remoteName}" nao encontrado`);
  const buttons = await getIrButtons(sid, target.gw.deviceId, target.remote.devId);
  const btn = buttons.find(b => (b.name || '').trim().toLowerCase() === buttonName.trim().toLowerCase());
  if (!btn) throw new Error(`Botao "${buttonName}" nao encontrado em ${target.remote.name}. Disponiveis: ${buttons.map(b => b.name.trim()).join(', ')}`);
  await sendIrButton(sid, target.gw.deviceId, target.remote.devId, btn.name, buttons);
  console.log(`OK comando enviado: ${btn.name.trim()} via ${target.gw.name} -> ${target.remote.name}`);
}

main().catch((err) => { console.error('ERRO', err.message); process.exit(1); });
