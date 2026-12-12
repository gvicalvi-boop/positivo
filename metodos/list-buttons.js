#!/usr/bin/env node
// Listar botoes de um remoto. Uso: node list-buttons.js "Fujitsu quarto"
require('dotenv').config();
const { getSession, listDevices, listRemotes, getIrButtons } = require('./lib/positivo-client');

async function main() {
  const name = process.argv[2];
  if (!name) throw new Error('Uso: node list-buttons.js "<nome do remoto>"');
  const sid = await getSession({ quiet: true });
  const devices = await listDevices(sid);
  const gateways = devices.filter(d => d.productId === 'lwpag3bu0faaowlj');
  let target = null;
  for (const gw of gateways) {
    const remotes = await listRemotes(sid, gw.deviceId);
    const r = remotes.find(x => (x.name || '').toLowerCase().includes(name.toLowerCase()));
    if (r) { target = { gw, remote: r }; break; }
  }
  if (!target) throw new Error(`Remoto "${name}" nao encontrado em nenhum gateway`);
  const buttons = await getIrButtons(sid, target.gw.deviceId, target.remote.devId);
  console.log(`Remoto: ${target.remote.name} (gateway ${target.gw.name})`);
  console.log(`Botoes (${buttons.length}):`);
  for (const b of buttons) console.log(`- ${b.name}`);
}

main().catch((err) => { console.error('ERRO', err.message); process.exit(1); });
