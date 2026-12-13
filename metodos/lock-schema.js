#!/usr/bin/env node
require('dotenv').config();
const { getSession, api, listDevices } = require('../lib/positivo-client');
async function main() {
  const sid = await getSession({ quiet: true });
  const devices = await listDevices(sid);
  const lock = devices.find(d => /fechadura/i.test(d.name || ''));
  const info = await api('tuya.m.device.get', { devId: lock.deviceId }, sid);
  const schema = JSON.parse(info.schema);
  for (const s of schema) {
    console.log(`DP ${s.id} | ${s.code} | mode=${s.mode} | type=${s.type} | ${s.name} | prop=${JSON.stringify(s.property)}`);
  }
  console.log('\nDPS atuais:', JSON.stringify(info.dps));
}
main().catch((err) => { console.error('ERRO', err.message); process.exit(1); });
