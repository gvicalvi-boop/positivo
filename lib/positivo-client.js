const fs = require('fs');
const path = require('path');
const { getSession, api } = require('../positivo');

const IR_VENDOR = '3';
const GATEWAY_PRODUCT_ID = 'lwpag3bu0faaowlj';
const DEVICES_FILE = path.join(__dirname, '../devices.json');

async function listDevices(sid, { quiet } = {}) {
  if (fs.existsSync(DEVICES_FILE) && !process.env.POSITIVO_REFRESH_DEVICES) {
    return JSON.parse(fs.readFileSync(DEVICES_FILE, 'utf8'));
  }

  const groups = await api('tuya.m.location.list', null, sid);
  const found = [];

  for (const group of groups) {
    const gid = group.groupId || group.gid || group.id;
    const list = await api('tuya.m.my.group.device.list', null, sid, { gid });

    for (const item of list) {
      const info = await api('tuya.m.device.get', { devId: item.devId }, sid);
      found.push({
        name: info.name || item.name,
        deviceId: info.devId || item.devId,
        localKey: info.localKey || info.local_key || null,
        ip: info.ip || process.env.DEVICE_IP || null,
        productId: info.productId,
        online: info.isOnline,
        category: info.category || info.productType,
        isGateway: info.productId === GATEWAY_PRODUCT_ID,
      });
    }
  }

  if (!quiet) {
    fs.writeFileSync(DEVICES_FILE, JSON.stringify(found, null, 2));
  }
  return found;
}

function getGateway(devices) {
  return (
    devices.find((d) => d.productId === GATEWAY_PRODUCT_ID) ||
    devices.find((d) => /controle|universal|ir/i.test(d.name || '')) ||
    devices.find((d) => d.deviceId === process.env.DEVICE_ID)
  );
}

// Multi-gateway: todos os Controles Universais da conta, na ordem da API.
function getGateways(devices) {
  const gws = devices.filter((d) => d.productId === GATEWAY_PRODUCT_ID);
  if (gws.length) return gws;
  const byName = devices.filter((d) => /controle|universal|ir/i.test(d.name || ''));
  if (byName.length) return byName;
  const gw = getGateway(devices);
  return gw ? [gw] : [];
}

function normName(s) {
  return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

// Lista os remotes de todos os gateways, agrupados por gateway.
async function listAllRemotes(sid, devices) {
  const gateways = getGateways(devices);
  const out = [];
  for (const gw of gateways) {
    const remotes = await listRemotes(sid, gw.deviceId);
    out.push({ gateway: gw, remotes });
  }
  return out;
}

async function listRemotes(sid, gatewayId) {
  return api('tuya.m.device.sub.list', { meshId: gatewayId }, sid);
}

function parseIrButtons(record, sid, gatewayId, remoteId) {
  if (record?.exts && JSON.parse(record.exts).study === 1) {
    return api(
      'tuya.m.infrared.learn.get',
      { devId: gatewayId, gwId: gatewayId, subDevId: remoteId, vender: IR_VENDOR },
      sid
    ).then((buttons) =>
      buttons.map((b) => ({
        name: b.keyName || b.name,
        learned: true,
        dps: {
          1: 'study_key',
          3: '',
          7: Buffer.from(BigInt(`0x${b.compressPulse}`).toString(16).padStart(2, '0'), 'hex').toString('base64'),
        },
      }))
    );
  }

  return api(
    'tuya.m.infrared.keydata.get',
    {
      devId: record.devId,
      devTypeId: String(record.devTypeId),
      gwId: record.gwId,
      remoteId: String(record.remoteId),
      vender: IR_VENDOR,
    },
    sid
  ).then((buttons) => {
    const list = buttons.compressPulseList || [];
    return list.map((b) => ({
      name: b.keyName || b.key,
      learned: false,
      dps: {
        1: 'send_ir',
        3: JSON.parse(b.exts)['99999'],
        4: b.compressPulse,
        10: 300,
        13: 0,
      },
    }));
  });
}

async function getIrButtons(sid, gatewayId, remoteId) {
  const record = await api(
    'tuya.m.infrared.record.get',
    { devId: remoteId, gwId: remoteId, subDevId: remoteId, vender: IR_VENDOR },
    sid
  );
  return parseIrButtons(record, sid, gatewayId, remoteId);
}

async function sendDps(sid, deviceId, gatewayId, dps) {
  return api(
    'tuya.m.device.dp.publish',
    { devId: deviceId, gwId: gatewayId, dps: JSON.stringify(dps) },
    sid
  );
}

// buttonName aceita string ou array de candidatos (aliases) — usa o 1º que existir.
async function sendIrButton(sid, gatewayId, remoteId, buttonName, buttonsCache) {
  const buttons = buttonsCache || (await getIrButtons(sid, gatewayId, remoteId));
  const candidates = (Array.isArray(buttonName) ? buttonName : [buttonName]).map(normName);
  const btn = buttons.find((b) => candidates.includes(normName(b.name)));
  if (!btn) {
    const names = buttons.map((b) => (b.name || '').trim()).join(', ');
    throw new Error(`Botão "${candidates[0]}" não encontrado. Disponíveis: ${names || '(nenhum)'}`);
  }
  await sendDps(sid, remoteId, gatewayId, btn.dps);
  return btn;
}

async function getDeviceStatus(sid, deviceId) {
  return api('tuya.m.device.dp.get', { devId: deviceId }, sid);
}

async function findRemote(sid, name) {
  const devices = await listDevices(sid, { quiet: true });
  const wanted = normName(name);
  const matches = [];
  for (const { gateway, remotes } of await listAllRemotes(sid, devices)) {
    for (const r of remotes) {
      if (normName(r.name) === wanted || r.devId === name) matches.push({ gateway, remote: r });
    }
  }
  if (!matches.length) {
    // Fallback: busca por substring, como antes, mas em todos os gateways.
    for (const { gateway, remotes } of await listAllRemotes(sid, devices)) {
      for (const r of remotes) {
        if (normName(r.name).includes(wanted)) matches.push({ gateway, remote: r });
      }
    }
  }
  if (!matches.length) {
    const all = (await listAllRemotes(sid, devices))
      .flatMap(({ gateway, remotes }) => remotes.map((r) => `${r.name} (${gateway.name})`))
      .join(', ');
    throw new Error(`Remoto "${name}" não encontrado. Disponíveis: ${all}`);
  }
  if (matches.length > 1) {
    const list = matches.map((m) => `${m.remote.name} (${m.gateway.name})`).join(', ');
    throw new Error(
      `Remoto "${name}" é ambíguo — encontrado em vários gateways: ${list}. Use o nome completo do remoto.`
    );
  }
  return matches[0];
}

module.exports = {
  IR_VENDOR,
  GATEWAY_PRODUCT_ID,
  getSession,
  api,
  listDevices,
  getGateway,
  getGateways,
  listAllRemotes,
  normName,
  listRemotes,
  getIrButtons,
  sendDps,
  sendIrButton,
  getDeviceStatus,
  findRemote,
};
