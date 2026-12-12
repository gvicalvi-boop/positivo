#!/usr/bin/env node
// Inspeciona o keydata.get bruto do remoto de biblioteca "Ar Condicionado quarto"
// para descobrir como decodificar o pulso e checar o bit do sensor (byte 14 bit 0).
require('dotenv').config();
const { getSession, api, findRemote } = require('./lib/positivo-client');
(async () => {
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, 'Ar Condicionado quarto');
  console.log('gateway:', gateway.name, '| remote:', remote.name, remote.devId);
  const record = await api('tuya.m.infrared.record.get', { devId: remote.devId, gwId: remote.devId, subDevId: remote.devId, vender: '3' }, sid);
  console.log('record keys:', Object.keys(record));
  console.log('record:', JSON.stringify(record).slice(0, 500));
  const kd = await api('tuya.m.infrared.keydata.get', {
    devId: record.devId, devTypeId: String(record.devTypeId), gwId: record.gwId,
    remoteId: String(record.remoteId), vender: '3',
  }, sid);
  console.log('keydata keys:', Object.keys(kd));
  const list = kd.compressPulseList || [];
  console.log('total:', list.length);
  for (const b of list.slice(0, 3)) {
    console.log('---', b.keyName || b.key);
    console.log('  keys:', Object.keys(b));
    console.log('  exts:', b.exts);
    console.log('  compressPulse:', JSON.stringify(b.compressPulse).slice(0, 300));
    console.log('  id/keyId/key:', b.id, b.keyId, b.key);
  }
})().catch((e) => { console.error('ERRO', e.message); process.exit(1); });
