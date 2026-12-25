// Inspeciona o schema (funções) e o status atual de cada gateway
// Controle Universal, procurando DPs de temperatura/umidade/sensor.
// Uso: node metodos/check-gateway-schema.js

const { getSession, api, listDevices, getGateways, GATEWAY_PRODUCT_IDS } = require('../lib/positivo-client');

async function main() {
  const sid = await getSession({ quiet: true });
  const devices = await listDevices(sid, { quiet: true });
  const gws = getGateways(devices);

  console.log(`${gws.length} gateways (${[...GATEWAY_PRODUCT_IDS].join(', ')})\n`);

  for (const gw of gws) {
    console.log('='.repeat(60));
    console.log(`${gw.name}  [${gw.productId}]  online=${gw.online}`);
    console.log('='.repeat(60));

    const info = await api('tuya.m.device.get', { devId: gw.deviceId }, sid).catch((e) => ({ error: e.message }));
    if (info.error) {
      console.log('  device.get ERRO:', info.error);
    } else {
      console.log('  productName:', info.productName || info.product_name || '?');
      console.log('  category:', info.category, '| productType:', info.productType, '| bv:', info.bv, '| cadv:', info.cadv);

      let schema = [];
      try { schema = JSON.parse(info.schema || '[]'); } catch {}
      if (schema.length) {
        console.log('  schema (funções do produto):');
        for (const dp of schema) {
          console.log(`    dp ${dp.id}  ${dp.code}  mode=${dp.mode}  type=${dp.type}  ${dp.property ? JSON.stringify(dp.property) : ''}`);
        }
      } else {
        console.log('  schema: (vazio)');
      }
      if (info.status) console.log('  status:', JSON.stringify(info.status));
    }

    const dps = await api('tuya.m.device.dp.get', { devId: gw.deviceId }, sid).catch((e) => ({ error: e.message }));
    console.log('  dp.get:', JSON.stringify(dps));
    console.log('');
  }
}

main().catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
