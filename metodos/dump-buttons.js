#!/usr/bin/env node
// Salva copia COMPLETA dos botoes de um remoto: nome + codigo IR (dps).
// Uso: node dump-buttons.js "fujitsu quarto" [arquivo-saida]
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { getSession, findRemote, getIrButtons } = require('./lib/positivo-client');

async function main() {
  const remoteName = process.argv[2];
  if (!remoteName) throw new Error('Informe o nome do remoto. Ex: node dump-buttons.js "fujitsu quarto"');
  const outPath = process.argv[3] || path.join(__dirname, '..', '..', '..', 'positivo', 'fujitsu-quarto-botoes-completo.json');
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, remoteName);
  const buttons = await getIrButtons(sid, gateway.deviceId, remote.devId);
  const data = {
    remoto: remote.name,
    gateway: gateway.name,
    gatewayDeviceId: gateway.deviceId,
    remoteId: remote.devId,
    total: buttons.length,
    salvoEm: new Date().toISOString(),
    botoes: buttons.map(b => ({ nome: b.name, aprendido: b.learned, dps: b.dps })),
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(data, null, 2));
  console.log(`Salvo: ${outPath} (${buttons.length} botoes)`);
  console.log('Exemplo:', JSON.stringify(buttons[0], null, 2).slice(0, 600));
}

main().catch((err) => { console.error('ERRO', err.message); process.exit(1); });
