#!/usr/bin/env node
// Copia local do remoto "fujitsu quarto": envia um botao LENDO O ARQUIVO
// de backup (fujitsu-quarto-botoes-completo.json), sem usar o remoto
// guardado na nuvem. Prova que o backup funciona.
// Uso: node send-from-backup.js "auto 21" [arquivo.json]
require('dotenv').config();
const fs = require('fs');
const { getSession, sendDps } = require('./lib/positivo-client');

async function main() {
  const buttonName = process.argv[2];
  if (!buttonName) throw new Error('Informe o botao. Ex: node send-from-backup.js "auto 21"');
  const file = process.argv[3] || '/home/hatch/workspace/positivo/fujitsu-quarto-botoes-completo.json';
  const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
  const wanted = buttonName.trim().toLowerCase();
  const btn = backup.botoes.find(b => (b.nome || '').trim().toLowerCase() === wanted)
    || backup.botoes.find(b => (b.nome || '').trim().toLowerCase().includes(wanted));
  if (!btn) throw new Error(`Botao "${buttonName}" nao encontrado no backup. Total: ${backup.botoes.length}`);
  console.log(`Backup: ${backup.remoto} (${backup.total} botoes) | gateway: ${backup.gateway}`);
  console.log(`Enviando "${btn.nome}" a partir do arquivo...`);
  const sid = await getSession({ quiet: true });
  await sendDps(sid, backup.remoteId, backup.gatewayDeviceId, btn.dps);
  console.log('OK comando enviado via backup.');
}

main().catch((err) => { console.error('ERRO', err.message); process.exit(1); });
