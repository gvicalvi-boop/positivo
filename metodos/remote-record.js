#!/usr/bin/env node
// Mostra o registro completo do remoto original (metadados p/ clonar).
require('dotenv').config();
const { getSession, api, findRemote } = require('./lib/positivo-client');
async function main() {
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, process.argv[2] || 'fujitsu quarto');
  console.log('gateway:', gateway.name, gateway.deviceId);
  console.log('remote:', remote.name, 'devId:', remote.devId);
  const record = await api('tuya.m.infrared.record.get', { devId: remote.devId, gwId: remote.devId, subDevId: remote.devId, vender: '3' }, sid);
  console.log(JSON.stringify(record, null, 2));
}
main().catch((err) => { console.error('ERRO', err.message); process.exit(1); });
