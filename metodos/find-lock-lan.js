#!/usr/bin/env node
// Acha a fechadura na LAN: testa o localKey dela em cada IP Tuya descoberto.
// Uso: node metodos/find-lock-lan.js
require('dotenv').config();
const TuyaDevice = require('tuyapi');
const { listDevices } = require('../lib/positivo-client');
const { getSession } = require('../positivo');

const IPS = process.argv.slice(2);
const FALLBACK_IPS = [
  '192.168.15.2', '192.168.15.6', '192.168.15.7', '192.168.15.8', '192.168.15.9',
  '192.168.15.10', '192.168.15.12', '192.168.15.19', '192.168.15.23',
  '192.168.15.25', '192.168.15.26', '192.168.15.29',
];

async function tryIp(ip, deviceId, localKey, timeoutMs = 6000) {
  const dev = new TuyaDevice({ id: deviceId, key: localKey, ip, version: 3.3 });
  let lastErr = 'sem resposta';
  dev.on('error', (e) => { lastErr = String(e && e.message || e).slice(0, 80); });
  try {
    const data = await Promise.race([
      (async () => {
        await dev.find();
        await dev.connect();
        return await dev.get({ schema: true });
      })(),
      new Promise((_, rej) => setTimeout(() => rej(new Error(`timeout ${timeoutMs}ms`)), timeoutMs)),
    ]);
    return { ip, ok: true, data };
  } catch (e) {
    return { ip, ok: false, err: lastErr !== 'sem resposta' ? lastErr : String(e.message || e).slice(0, 80) };
  } finally {
    try { dev.disconnect(); } catch {}
  }
}

async function main() {
  const sid = await getSession({ quiet: true });
  const devices = await listDevices(sid, { quiet: true });
  const lock = devices.find((d) => /fechadura/i.test(d.name || ''));
  if (!lock) throw new Error('Fechadura não encontrada');
  if (!lock.localKey) throw new Error('localKey da fechadura não está em devices.json — rode node positivo.js');

  console.log(`Fechadura: ${lock.name} (${lock.deviceId})`);
  const ips = IPS.length ? IPS : FALLBACK_IPS;

  for (const ip of ips) {
    const r = await tryIp(ip, lock.deviceId, lock.localKey);
    if (r.ok) {
      console.log(`${ip} ✅ CONECTOU — DPS:`);
      console.log(JSON.stringify(r.data, null, 2));
      return;
    }
    console.log(`${ip} — ${r.err}`);
  }
  console.log('Nenhum IP aceitou a chave da fechadura.');
}

main().then(() => process.exit(0)).catch((e) => { console.error('ERRO', e.message); process.exit(1); });
