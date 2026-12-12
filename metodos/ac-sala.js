#!/usr/bin/env node
// Test: ligar ar da sala em 23C no frio.
// Uso: node ac-sala.js
require('dotenv').config();
const { getSession, listDevices, listRemotes, getIrButtons, sendIrButton } = require('./lib/positivo-client');

async function main() {
  const sid = await getSession({ quiet: true });
  const devices = await listDevices(sid);
  const gateways = devices.filter(d => d.productId === 'lwpag3bu0faaowlj');
  console.log(`Gateways: ${gateways.map(g => g.name).join(' | ')}`);

  let target = null;
  for (const gw of gateways) {
    const remotes = await listRemotes(sid, gw.deviceId);
    console.log(`\nGateway ${gw.name}: ${remotes.map(r => r.name).join(', ')}`);
    const r = remotes.find(x => (x.name || '').toLowerCase().includes('ar condicionado sala'));
    if (r) { target = { gw, remote: r }; break; }
  }
  if (!target) throw new Error('Remoto "Ar Condicionado sala" nao encontrado em nenhum gateway');

  console.log(`\nRemoto encontrado: ${target.remote.name} no gateway ${target.gw.name}`);
  const buttons = await getIrButtons(sid, target.gw.deviceId, target.remote.devId);
  console.log(`Botoes (${buttons.length}): ${buttons.map(b => b.name).join(', ')}`);

  const wanted = ['M0_T23_S0', 'power on', 'power'];
  let btnName = wanted.find(w => buttons.some(b => (b.name || '').toLowerCase() === w.toLowerCase()));
  if (!btnName) throw new Error('Nenhum botao de ligar 23C encontrado na lista acima');
  console.log(`\nEnviando botao: ${btnName}`);
  const btn = await sendIrButton(sid, target.gw.deviceId, target.remote.devId, btnName, buttons);
  console.log(`\nOK comando enviado: ${btn.name} via ${target.gw.name} -> ${target.remote.name}`);
}

main().catch((err) => { console.error('ERRO', err.message); process.exit(1); });
