const fs = require('fs');
const path = require('path');
const { getSession, api, invalidateSession } = require('../positivo');

const IR_VENDOR = '3';
const GATEWAY_PRODUCT_ID = 'lwpag3bu0faaowlj';
// Modelo anterior do Controle Universal ("redondo") — protocolo DP201 ir_send (JSON).
const LEGACY_GATEWAY_PRODUCT_ID = 'vfporw46xvu4rvvm';
const GATEWAY_PRODUCT_IDS = new Set([GATEWAY_PRODUCT_ID, LEGACY_GATEWAY_PRODUCT_ID]);
const DEVICES_FILE = path.join(__dirname, '../devices.json');

async function listDevices(sid, { quiet } = {}) {
  if (fs.existsSync(DEVICES_FILE) && !process.env.POSITIVO_REFRESH_DEVICES) {
    try {
      const cached = JSON.parse(fs.readFileSync(DEVICES_FILE, 'utf8'));
      if (Array.isArray(cached) && cached.length) return cached;
    } catch {
      // devices.json corrompido — busca de novo na API
    }
  }

  const groups = await api('tuya.m.location.list', null, sid);
  const found = [];

  for (const group of groups) {
    const gid = group.groupId || group.gid || group.id;
    // Casa compartilhada pode continuar listada após perder acesso —
    // isola o erro para uma casa não derrubar as demais.
    const list = await api('tuya.m.my.group.device.list', null, sid, { gid }).catch(() => []);

    for (const item of list) {
      const info = await api('tuya.m.device.get', { devId: item.devId }, sid).catch(() => null);
      if (!info) continue;
      found.push({
        name: info.name || item.name,
        deviceId: info.devId || item.devId,
        localKey: info.localKey || info.local_key || null,
        ip: info.ip || process.env.DEVICE_IP || null,
        productId: info.productId,
        online: info.isOnline,
        category: info.category || info.productType,
        isGateway: GATEWAY_PRODUCT_IDS.has(info.productId),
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
    devices.find((d) => GATEWAY_PRODUCT_IDS.has(d.productId)) ||
    devices.find((d) => /controle|universal|ir/i.test(d.name || '')) ||
    devices.find((d) => d.deviceId === process.env.DEVICE_ID)
  );
}

// Multi-gateway: todos os Controles Universais da conta, na ordem da API.
function getGateways(devices) {
  const gws = devices.filter((d) => GATEWAY_PRODUCT_IDS.has(d.productId));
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
// Gateway offline pode responder PERMISSION_DENIED — registra o erro e segue
// em vez de derrubar a listagem inteira.
async function listAllRemotes(sid, devices) {
  const gateways = getGateways(devices);
  const out = [];
  for (const gw of gateways) {
    try {
      const remotes = await listRemotes(sid, gw.deviceId);
      out.push({ gateway: gw, remotes });
    } catch (err) {
      out.push({ gateway: gw, remotes: [], error: err.message });
    }
  }
  return out;
}

async function listRemotes(sid, gatewayId) {
  return api('tuya.m.device.sub.list', { meshId: gatewayId }, sid);
}

function parseIrButtons(record, sid, gatewayId, remoteId) {
  if (!record) throw new Error(`Registro IR do remoto ${remoteId} não encontrado`);
  const safeExts = (raw) => {
    try { return JSON.parse(raw || '{}'); } catch { return {}; }
  };
  const study = Number(safeExts(record.exts).study) || 0;

  const fetchKeydata = () =>
    api(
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
      return list.map((b) => {
        const head = safeExts(b.exts)['99999'] || '';
        return {
          name: b.keyName || b.key,
          learned: false,
          compressedPulse: String(b.compressPulse),
          head,
          dps: {
            1: 'send_ir',
            3: head,
            4: b.compressPulse,
            10: 300,
            13: 0,
          },
        };
      });
    });

  if (!study) return fetchKeydata();

  // study 1/2/4 = remoto aprendido — teclas vêm do learn.get, não do keydata.
  return api(
    'tuya.m.infrared.learn.get',
    { devId: gatewayId, gwId: gatewayId, subDevId: remoteId, vender: IR_VENDOR },
    sid
  ).then((buttons) => {
    if (!buttons.length) return fetchKeydata();
    return buttons.map((b) => {
      // compressPulse já é hex — a conversão via BigInt apagava bytes 0x00
      // à esquerda e deslocava os timings do pulso.
      const hex = String(b.compressPulse || '');
      const pulse64 = Buffer.from(hex.length % 2 ? `0${hex}` : hex, 'hex').toString('base64');
      return {
        name: b.keyName || b.name,
        learned: true,
        pulse64,
        dps: { 1: 'study_key', 3: '', 7: pulse64 },
      };
    });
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

function gatewayProductId(gatewayId) {
  try {
    const devices = JSON.parse(fs.readFileSync(DEVICES_FILE, 'utf8'));
    return devices.find((d) => d.deviceId === gatewayId)?.productId || null;
  } catch {
    return null;
  }
}

// Modelo "redondo" (vfporw): envio é DP 201 ir_send = JSON no próprio gateway.
// key1: "1"+base64(timings µs) p/ teclas aprendidas; "0"+compressPulse p/ teclas
// de biblioteca (head = exts 99999).
function legacyIrPayload(btn) {
  const raw = btn.learned
    ? { head: '', key1: `1${btn.pulse64}` }
    : { head: btn.head, key1: `0${btn.compressedPulse}` };
  return JSON.stringify({ control: 'send_ir', type: 0, delay: 300, ...raw });
}

// buttonName aceita string ou array de candidatos (aliases) — usa o 1º que existir.
async function sendIrButton(sid, gatewayId, remoteId, buttonName, buttonsCache) {
  const buttons = buttonsCache || (await getIrButtons(sid, gatewayId, remoteId));
  const candidates = (Array.isArray(buttonName) ? buttonName : [buttonName]).map(normName).filter(Boolean);
  if (!candidates.length) throw new Error('Nenhum botão candidato informado');
  const btn = buttons.find((b) => candidates.includes(normName(b.name)));
  if (!btn) {
    const names = buttons.map((b) => (b.name || '').trim()).join(', ');
    throw new Error(`Botão "${candidates[0]}" não encontrado. Disponíveis: ${names || '(nenhum)'}`);
  }
  if (gatewayProductId(gatewayId) === LEGACY_GATEWAY_PRODUCT_ID) {
    await sendDps(sid, gatewayId, gatewayId, { 201: legacyIrPayload(btn) });
  } else {
    await sendDps(sid, remoteId, gatewayId, btn.dps);
  }
  return btn;
}

async function getDeviceStatus(sid, deviceId) {
  return api('tuya.m.device.dp.get', { devId: deviceId }, sid);
}

async function findRemote(sid, name) {
  const devices = await listDevices(sid, { quiet: true });
  const grouped = await listAllRemotes(sid, devices);
  const wanted = normName(name);
  const matches = [];
  for (const { gateway, remotes } of grouped) {
    for (const r of remotes) {
      if (normName(r.name) === wanted || r.devId === name) matches.push({ gateway, remote: r });
    }
  }
  if (!matches.length) {
    // Fallback: busca por substring, como antes, mas em todos os gateways.
    for (const { gateway, remotes } of grouped) {
      for (const r of remotes) {
        if (normName(r.name).includes(wanted)) matches.push({ gateway, remote: r });
      }
    }
  }
  if (!matches.length) {
    const all = grouped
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
  GATEWAY_PRODUCT_IDS,
  getSession,
  api,
  invalidateSession,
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
