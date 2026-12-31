// Controle genérico de devices Tuya nativos (lâmpadas, interruptores, tomadas).
// Capacidades detectadas pelo schema: switch_led (lâmpada), switch_N (canais),
// cur_power/cur_voltage (medição de energia), colour_data (RGB).
// Fechadura e gateways ficam de fora — têm módulos próprios.

const { api, getDeviceStatus, sendDps, normName, GATEWAY_PRODUCT_ID } = require('./positivo-client');
const { LOCK_DEVICE_ID } = require('./lock');

const EXCLUDE_PRODUCTS = new Set([
  GATEWAY_PRODUCT_ID,
  'm6ri9lo6lv1jkri7', // fechadura
  'X54enXVZyZCvH0Ar',
  '91aksdftymyl3bol',
  'vfporw46xvu4rvvm',
  'jllh2kdbGM0QTdf1',
  'ZAx1jolkKaiu8JtM',
  'qzktzhehinzsz2je', // remotos IR virtuais
]);

function parseSchema(schemaJson) {
  let schema = [];
  try { schema = JSON.parse(schemaJson || '[]'); } catch {}
  const byCode = {};
  for (const dp of schema) byCode[dp.code] = dp;
  return { schema, byCode };
}

function capabilities(byCode) {
  const caps = { type: 'unknown' };
  if (byCode.switch_led) caps.type = 'light';
  else if (byCode.switch_1) caps.type = byCode.switch_2 ? 'switch2' : 'switch';

  caps.switches = Object.keys(byCode)
    .filter((c) => /^switch(_led|_\d+)?$/.test(c) && byCode[c].mode !== 'ro')
    .map((c) => ({ code: c, id: byCode[c].id }));

  if (byCode.bright_value) caps.bright = { id: byCode.bright_value.id, min: byCode.bright_value.property?.min ?? 10, max: byCode.bright_value.property?.max ?? 1000 };
  if (byCode.temp_value) caps.temp = { id: byCode.temp_value.id, min: byCode.temp_value.property?.min ?? 0, max: byCode.temp_value.property?.max ?? 1000 };
  if (byCode.colour_data) caps.colorId = byCode.colour_data.id;
  if (byCode.work_mode) { caps.modeId = byCode.work_mode.id; caps.workModes = byCode.work_mode.property?.range || []; }
  if (byCode.countdown) caps.countdown = byCode.countdown.id;
  if (byCode.cur_power) caps.energy = { power: byCode.cur_power.id, voltage: byCode.cur_voltage?.id, current: byCode.cur_current?.id };
  return caps;
}

// Lista devices controláveis com capacidades detectadas.
async function listSmartDevices(sid, devices) {
  const out = [];
  for (const d of devices) {
    if (EXCLUDE_PRODUCTS.has(d.productId) || d.deviceId === LOCK_DEVICE_ID) continue;
    const info = await api('tuya.m.device.get', { devId: d.deviceId }, sid).catch(() => null);
    if (!info) continue;
    const { byCode } = parseSchema(info.schema);
    const caps = capabilities(byCode);
    if (caps.type === 'unknown') continue;
    out.push({ name: d.name, deviceId: d.deviceId, online: d.online, category: caps.type, caps });
  }
  return out;
}

// Status amigável: switches por canal + energia.
async function getSmartStatus(sid, device) {
  const dps = await getDeviceStatus(sid, device.deviceId);
  const caps = device.caps;
  const state = { online: device.online };
  for (const sw of caps.switches) {
    const ch = sw.code === 'switch_1' ? 'main' : sw.code;
    state[ch] = !!dps[sw.id];
  }
  if (caps.type === 'light') {
    if (caps.bright) state.bright = dps[caps.bright.id];
    if (caps.temp) state.temp = dps[caps.temp.id];
    if (caps.modeId) state.workMode = dps[caps.modeId];
  }
  if (caps.energy) {
    state.energy = {
      powerW: (dps[caps.energy.power] || 0) / 10,
      voltageV: (dps[caps.energy.voltage] || 0) / 10,
      currentMA: dps[caps.energy.current] || 0,
    };
  }
  return state;
}

// HSV (h 0-360, s/v 0-1000) -> colour_data hex do padrão Tuya (hhhhssssvvvv).
function hsvToColourData(h, s, v) {
  const hex = (n) => Math.round(n).toString(16).padStart(4, '0');
  return hex(h) + hex(s) + hex(v);
}

// Monta e publica os DPs de um comando. cmd:
//   { on: bool, channel: 1|2, bright: 10-1000, temp: 0-1000,
//     color: {h,s,v}, mode: 'white'|'colour'|'scene'|'music', countdown: s }
async function controlDevice(sid, device, cmd) {
  const caps = device.caps;
  const dps = {};

  if (cmd.on !== undefined) {
    const code = cmd.channel && caps.type !== 'light' ? `switch_${cmd.channel}` : caps.switches[0]?.code;
    const sw = caps.switches.find((s) => s.code === code);
    if (!sw) throw new Error(`Canal ${code} não existe nesse device`);
    dps[sw.id] = !!cmd.on;
  }
  if (cmd.bright !== undefined && caps.bright) {
    dps[caps.bright.id] = Math.min(caps.bright.max, Math.max(caps.bright.min, Math.round(cmd.bright)));
  }
  if (cmd.temp !== undefined && caps.temp) {
    dps[caps.temp.id] = Math.min(caps.temp.max, Math.max(caps.temp.min, Math.round(cmd.temp)));
  }
  if (cmd.color && caps.colorId) {
    const { h = 0, s = 1000, v = 1000 } = cmd.color;
    dps[caps.colorId] = hsvToColourData(h, s, v);
    if (caps.modeId) dps[caps.modeId] = 'colour'; // garante modo cor
  }
  if (cmd.mode && caps.modeId && caps.workModes.includes(cmd.mode)) dps[caps.modeId] = cmd.mode;
  if (cmd.countdown !== undefined && caps.countdown) dps[caps.countdown] = Math.max(0, Math.round(cmd.countdown));

  if (!Object.keys(dps).length) throw new Error('Nenhum comando aplicável a esse device');
  await sendDps(sid, device.deviceId, device.deviceId, dps);
  return dps;
}

// Acha device por nome (exato -> substring).
function findSmartDevice(smartDevices, name) {
  const wanted = normName(name);
  let m = smartDevices.filter((d) => normName(d.name) === wanted);
  if (!m.length) m = smartDevices.filter((d) => normName(d.name).includes(wanted));
  if (!m.length) throw new Error(`Device "${name}" não encontrado`);
  if (m.length > 1) throw new Error(`"${name}" é ambíguo: ${m.map((d) => d.name).join(', ')}`);
  return m[0];
}

module.exports = {
  listSmartDevices,
  getSmartStatus,
  controlDevice,
  findSmartDevice,
  hsvToColourData,
};
