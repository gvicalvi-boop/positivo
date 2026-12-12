#!/usr/bin/env node
// Procurar botao "alto21" / "alto 21" em todos os remotos.
// Uso: node find-button.js alto
require('dotenv').config();
const { getSession, listDevices, listRemotes, getIrButtons } = require('./lib/positivo-client');

async function main() {
  const q = (process.argv[2] || 'alto').toLowerCase();
  const sid = await getSession({ quiet: true });
  const devices = await listDevices(sid);
  const gateways = devices.filter(d => d.productId === 'lwpag3bu0faaowlj');
  for (const gw of gateways) {
    const remotes = await listRemotes(sid, gw.deviceId);
    for (const r of remotes) {
      const buttons = await getIrButtons(sid, gw.deviceId, r.devId);
      const hits = buttons.filter(b => (b.name || '').toLowerCase().replace(/\s+/g, '').includes(q.replace(/\s+/g, '')) || (b.name || '').toLowerCase().includes(q));
      if (hits.length) console.log(`${gw.name} -> ${r.name}: ${hits.map(b => b.name).join(', ')}`);
    }
  }
  console.log('busca concluida');
}

main().catch((err) => { console.error('ERRO', err.message); process.exit(1); });
