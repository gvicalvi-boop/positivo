#!/usr/bin/env node
// Investigar a fechadura: info + status DPS.
// Uso: node lock-info.js
require('dotenv').config();
const { getSession, api, listDevices, getDeviceStatus } = require('../lib/positivo-client');

async function main() {
  const sid = await getSession({ quiet: true });
  const devices = await listDevices(sid);
  const lock = devices.find(d => /fechadura/i.test(d.name || ''));
  if (!lock) throw new Error('Fechadura nao encontrada na lista de dispositivos');
  console.log('Fechadura:', lock.name);
  console.log('online:', lock.online, '| productId:', lock.productId, '| category:', lock.category);
  console.log('deviceId:', lock.deviceId);
  const info = await api('tuya.m.device.get', { devId: lock.deviceId }, sid);
  console.log('\ndevice.get keys:', Object.keys(info).join(', '));
  console.log(JSON.stringify(info, null, 2).slice(0, 4000));
  try {
    const status = await getDeviceStatus(sid, lock.deviceId);
    console.log('\n--- status DPS ---');
    console.log(JSON.stringify(status, null, 2));
  } catch (e) {
    console.log('\nstatus DPS falhou:', e.message);
  }
}

main().catch((err) => { console.error('ERRO', err.message); process.exit(1); });
