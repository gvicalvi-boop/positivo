const {
  getSession,
  invalidateSession,
  listDevices,
  getGateway,
  listAllRemotes,
  listRemotes,
  getIrButtons,
  sendIrButton,
  getDeviceStatus,
  findRemote,
} = require('./positivo-client');
const { getLocalStatus } = require('./local-device');
const { getCatalog, resolveTvButton, resolveAcAction } = require('./commands');
const lock = require('./lock');
const scenes = require('./scenes');
const smartDevices = require('./devices');
const vacuum = require('./vacuum');

async function withSession(fn) {
  const sid = await getSession({ quiet: true });
  try {
    return await fn(sid);
  } catch (err) {
    // Sessão pode expirar entre a validação e a chamada — refaz login e tenta 1x.
    if (!String(err.message).includes('USER_SESSION_INVALID')) throw err;
    invalidateSession();
    const fresh = await getSession({ quiet: true, force: true });
    return fn(fresh);
  }
}

async function getDevices() {
  return withSession((sid) => listDevices(sid, { quiet: true }));
}

async function getRemotes() {
  return withSession(async (sid) => {
    const devices = await listDevices(sid, { quiet: true });
    const grouped = await listAllRemotes(sid, devices);
    if (!grouped.length) throw new Error('Gateway não encontrado');
    return {
      gateways: grouped.map(({ gateway, remotes, error }) => ({
        name: gateway.name,
        deviceId: gateway.deviceId,
        online: gateway.online,
        error: error || null,
        remotes: remotes.map((r) => ({
          name: r.name || r.devId,
          deviceId: r.devId,
          productId: r.productId,
        })),
      })),
    };
  });
}

async function getButtons(remoteName) {
  return withSession(async (sid) => {
    const { gateway, remote } = await findRemote(sid, remoteName);
    const buttons = await getIrButtons(sid, gateway.deviceId, remote.devId);
    return {
      remote: remote.name || remote.devId,
      buttons: buttons.map((b) => ({ name: b.name, learned: b.learned })),
    };
  });
}

async function sendIr(remoteName, buttonName) {
  return withSession(async (sid) => {
    const { gateway, remote } = await findRemote(sid, remoteName);
    const btn = await sendIrButton(sid, gateway.deviceId, remote.devId, buttonName);
    return {
      remote: remote.name || remote.devId,
      gateway: gateway.name,
      button: btn.name,
      via: 'cloud',
    };
  });
}

async function sendTv(commandId, remoteName = 'TV sala') {
  const button = resolveTvButton(commandId);
  const result = await sendIr(remoteName, button);
  return { ...result, command: commandId };
}

async function sendAc({ action, mode = 0, temp = 22, fan = 0, remote = 'Ar Condicionado sala' }) {
  const candidates = resolveAcAction(action, { mode, temp, fan });
  if (!candidates.length) throw new Error(`Sem tecla IR mapeada para action=${action} mode=${mode}`);
  const result = await sendIr(remote, candidates);
  return { ...result, action, mode, temp, fan };
}

async function getStatus(deviceId) {
  return withSession((sid) => getDeviceStatus(sid, deviceId || process.env.DEVICE_ID));
}

async function getLockStatus() {
  return withSession((sid) => lock.getLockStatus(sid));
}

// Destranca a fechadura. Exige pedido de abertura remota acionado no teclado
// físico — a função espera até timeoutMs por ele e confirma via API.
async function unlockLock(timeoutMs = 240000) {
  return withSession((sid) => lock.unlockViaRequest(sid, lock.LOCK_DEVICE_ID, timeoutMs));
}

// ── Auto-aprovação de pedido de abertura ─────────────
// A fechadura só destranca remoto com pedido pendente (alguém toca o teclado).
// Armado, o servidor vigia o DP9 e aprova sozinho — o visitante toca a
// campainha e a porta abre sem ninguém precisar agir. Desarma sozinho no
// fim da janela ou depois de aprovar um pedido.
let autoApprove = { armed: false, until: 0, timer: null, lastEvent: null };

function stopAutoApprove() {
  if (autoApprove.timer) clearInterval(autoApprove.timer);
  autoApprove = { armed: false, until: 0, timer: null, lastEvent: autoApprove.lastEvent };
}

async function setLockAutoApprove(enabled, minutes = 120) {
  stopAutoApprove();
  if (!enabled) return { armed: false };

  autoApprove.armed = true;
  autoApprove.until = Date.now() + Math.min(minutes, 720) * 60000;
  autoApprove.timer = setInterval(async () => {
    if (Date.now() > autoApprove.until) { stopAutoApprove(); return; }
    try {
      const st = await getLockStatus();
      if (st.unlockRequest > 0) {
        const sid = await getSession({ quiet: true });
        await lock.confirmRemoteUnlock(sid);
        autoApprove.lastEvent = { at: Date.now(), action: 'approved' };
        stopAutoApprove();
      }
    } catch (e) {
      autoApprove.lastEvent = { at: Date.now(), action: 'error', error: e.message };
    }
  }, 2000);
  autoApprove.timer.unref?.();
  return { armed: true, until: autoApprove.until };
}

const getLockAutoApprove = () => ({
  armed: autoApprove.armed && Date.now() <= autoApprove.until,
  until: autoApprove.until,
  lastEvent: autoApprove.lastEvent,
});

const getLockMembers = () => withSession((sid) => lock.listMembers(sid));

const getLockPasswords = (type, status) =>
  withSession((sid) => lock.listTempPasswords(sid, { type, status }));

const createLockPassword = (opts) =>
  withSession((sid) => lock.createTempPassword(sid, opts));

const revokeLockPassword = (pwdId) =>
  withSession((sid) => lock.revokeTempPassword(sid, pwdId));

async function getScenes() {
  return withSession((sid) => scenes.listScenes(sid));
}

async function runScene(name) {
  return withSession((sid) => scenes.runSceneByName(sid, name));
}

const getSceneDetail = (gid, ruleId) =>
  withSession(async (sid) => {
    const d = await scenes.getSceneDetail(sid, gid, ruleId);
    return {
      ruleId: d.id || d.ruleId || ruleId,
      name: d.name,
      enabled: d.enabled,
      matchType: d.matchType,
      stickyOnTop: d.stickyOnTop,
      description: d.description,
      background: d.background,
      actions: (d.actions || []).map(scenes.summarizeAction),
      conditions: d.statusConditions || d.conditions || [],
    };
  });

const setSceneEnabled = (ruleId, enabled) =>
  withSession((sid) => scenes.setSceneEnabled(sid, ruleId, enabled));

const renameScene = (gid, ruleId, name) =>
  withSession((sid) => scenes.updateScene(sid, gid, ruleId, { name }));

const deleteScene = (ruleId) =>
  withSession((sid) => scenes.deleteScene(sid, ruleId));

const removeSceneAction = (gid, ruleId, index) =>
  withSession((sid) => scenes.removeSceneAction(sid, gid, ruleId, index));

const addSceneAction = (gid, ruleId, spec) =>
  withSession((sid) => scenes.addSceneAction(sid, gid, ruleId, spec));

// ── Conta (perfil, unidades, casas, cômodos) ────
const account = require('./account');
const getAccount = () =>
  withSession(async (sid) => {
    const [user, homes] = await Promise.all([account.getUserInfo(sid), account.getHomes(sid)]);
    const rooms = {};
    for (const h of homes) rooms[h.gid] = await account.getRooms(sid, h.gid).catch(() => []);
    return { user, homes, rooms };
  });
const renameHome = (gid, name) => withSession((sid) => account.renameHome(sid, gid, name));
const renameRoom = (roomId, name) => withSession((sid) => account.renameRoom(sid, roomId, name));
const setTempUnit = (tempUnit) => withSession((sid) => account.setTempUnit(sid, tempUnit));
const setTimezone = (timezoneId) => withSession((sid) => account.setTimezone(sid, timezoneId));

// Devices nativos controláveis (lâmpadas, interruptores, tomadas c/ medição).
async function getSmartDevices() {
  return withSession(async (sid) => {
    const devices = await listDevices(sid, { quiet: true });
    const list = await smartDevices.listSmartDevices(sid, devices);
    return list.map((d) => ({
      name: d.name,
      deviceId: d.deviceId,
      online: d.online,
      category: d.category,
      capabilities: {
        switches: d.caps.switches.length,
        bright: !!d.caps.bright,
        temp: !!d.caps.temp,
        color: !!d.caps.colorId,
        workModes: d.caps.workModes,
        energy: !!d.caps.energy,
      },
    }));
  });
}

async function getSmartDeviceStatus(name) {
  return withSession(async (sid) => {
    const devices = await listDevices(sid, { quiet: true });
    const list = await smartDevices.listSmartDevices(sid, devices);
    const dev = smartDevices.findSmartDevice(list, name);
    const state = await smartDevices.getSmartStatus(sid, dev);
    return { name: dev.name, category: dev.category, ...state };
  });
}

// cmd: { on, channel, bright, temp, color:{h,s,v}, mode, countdown }
async function controlDevice(name, cmd) {
  return withSession(async (sid) => {
    const devices = await listDevices(sid, { quiet: true });
    const list = await smartDevices.listSmartDevices(sid, devices);
    const dev = smartDevices.findSmartDevice(list, name);
    const dps = await smartDevices.controlDevice(sid, dev, cmd);
    return { device: dev.name, sent: dps };
  });
}

// ── Aspirador Xiaomi (Maria) ────────────────────
const VACUUM_MAP_PNG = require('path').join(__dirname, '..', 'storage', 'vacuum-map.png');
const getVacuumStatus = () => vacuum.status();
const getVacuumRooms = () => vacuum.rooms();
const getVacuumZones = () => vacuum.zones();
const getVacuumMap = () => vacuum.map(VACUUM_MAP_PNG);
const vacuumAction = (name, params) => {
  // "Base" escolhe ação por estado: ocupado vira stop-and-gocharge (6.15);
  // start-charge (3.1) direto em faxina deixa o robô perdido.
  if (name === 'dock') return vacuum.dock();
  if (!vacuum.ACTIONS[name]) throw new Error(`ação desconhecida: ${name} (${Object.keys(vacuum.ACTIONS).join(', ')})`);
  return vacuum.action(name, params);
};
const vacuumSet = (prop, value) => {
  if (!vacuum.PROPS[prop]) throw new Error(`propriedade desconhecida: ${prop} (${Object.keys(vacuum.PROPS).join(', ')})`);
  return vacuum.setProp(prop, value);
};
const vacuumSetZones = (restricted, walls) => vacuum.setZones(restricted, walls);
const vacuumSetZonesSimple = (restrictedRects, wallLines) => vacuum.setZonesSimple(restrictedRects, wallLines);
const getVacuumMaps = () => vacuum.maps();
const getVacuumWhere = () => vacuum.where();
const vacuumSetMap = (id) => vacuum.setMap(id);
const vacuumDeleteMap = (id) => vacuum.deleteMap(id);
const vacuumCleanRooms = (ids) => {
  if (!Array.isArray(ids) || !ids.length || !ids.every((i) => Number.isInteger(i))) {
    throw new Error('ids deve ser uma lista de ids de cômodo (ex.: [8])');
  }
  return vacuum.cleanRooms(ids);
};
const vacuumRenameRoom = (id, name) => {
  if (!Number.isInteger(id) || !name) throw new Error('id inteiro e name obrigatórios');
  return vacuum.renameRoom(id, name);
};
const vacuumRoomConfigs = () => vacuum.getRoomConfigs();
const VACUUM_ROOM_FIELDS = { fan_level: [1, 4], water_level: [0, 3], clean_times: [1, 2], mop_mode: [0, 2] };
const vacuumSetRoomConfig = (id, patch) => {
  if (!Number.isInteger(id)) throw new Error('id inteiro obrigatório');
  const clean = {};
  for (const [k, v] of Object.entries(patch || {})) {
    if (!(k in VACUUM_ROOM_FIELDS)) continue;
    const [min, max] = VACUUM_ROOM_FIELDS[k];
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${k}: inteiro ${min}-${max}`);
    clean[k] = n;
  }
  if ('on' in (patch || {})) clean.on = !!patch.on;
  if (!Object.keys(clean).length) throw new Error(`campos: ${Object.keys(VACUUM_ROOM_FIELDS).join(', ')}, on`);
  return vacuum.setRoomConfig(id, clean);
};
const vacuumZoneClean = (rects) => {
  if (!Array.isArray(rects) || !rects.length) throw new Error('rects: lista de [x1,y1,x2,y2]');
  return vacuum.zoneClean(rects);
};
const vacuumSplitRoom = (roomId, line) => {
  if (!Number.isInteger(roomId) || !Array.isArray(line) || line.length !== 4) {
    throw new Error('roomId inteiro e line [x1,y1,x2,y2] obrigatórios');
  }
  return vacuum.splitRoom(roomId, line.map(Number));
};
const vacuumMergeRooms = (ids) => {
  if (!Array.isArray(ids) || ids.length < 2 || !ids.every((i) => Number.isInteger(i))) {
    throw new Error('ids: lista com 2+ ids de cômodo');
  }
  return vacuum.mergeRooms(ids);
};
const vacuumSetMapName = (id, name) => {
  if (!Number.isInteger(id) || !name) throw new Error('id inteiro e name obrigatórios');
  return vacuum.setMapName(id, name);
};
const vacuumSaveMap = () => vacuum.saveMap();
const vacuumSchedules = () => vacuum.schedules();
const vacuumAddSchedule = (s) => vacuum.addSchedule(s);
const vacuumEditSchedule = (s) => vacuum.editSchedule(s);
const vacuumDelSchedule = (id) => vacuum.delSchedule(Number(id));
const vacuumDnd = () => vacuum.getDnd();
const vacuumSetDnd = (on) => vacuum.setDnd(!!on);
const vacuumResetConsumable = (which) => vacuum.resetConsumable(which);
const vacuumRemoteEnter = () => vacuum.remoteEnter();
const vacuumRemoteDrive = (dir) => vacuum.remoteDrive(dir);
const vacuumSystemInfo = () => vacuum.systemInfo();
const vacuumHistory = () => vacuum.history();
const vacuumVoices = () => vacuum.voices();
const vacuumVoiceStatus = () => vacuum.voiceStatus();
const vacuumDownloadVoice = (code) => vacuum.downloadVoice(code);
const vacuumZoneConfigs = (ids) => vacuum.getZoneConfigs(ids || []);

// ── Sensor temperatura/umidade BLE (MJ_HT_V1) ────
const thermo = require('./thermo');
let thermoCache = null;
const getThermo = async () => {
  const r = await thermo.readSensor();
  thermoCache = r;
  return r;
};
const getThermoCached = () => thermoCache;

module.exports = {
  getCatalog,
  getDevices,
  getRemotes,
  getButtons,
  sendIr,
  sendTv,
  sendAc,
  getStatus,
  getLocalStatus,
  getLockStatus,
  unlockLock,
  setLockAutoApprove,
  getLockAutoApprove,
  getLockMembers,
  getLockPasswords,
  createLockPassword,
  revokeLockPassword,
  getScenes,
  runScene,
  getSceneDetail,
  setSceneEnabled,
  renameScene,
  deleteScene,
  removeSceneAction,
  addSceneAction,
  getAccount,
  renameHome,
  renameRoom,
  setTempUnit,
  setTimezone,
  getSmartDevices,
  getSmartDeviceStatus,
  controlDevice,
  getVacuumStatus,
  getVacuumRooms,
  getVacuumZones,
  getVacuumMap,
  vacuumAction,
  vacuumSet,
  vacuumSetZones,
  vacuumSetZonesSimple,
  getVacuumMaps,
  getVacuumWhere,
  vacuumSetMap,
  vacuumDeleteMap,
  vacuumCleanRooms,
  vacuumRenameRoom,
  vacuumRoomConfigs,
  vacuumSetRoomConfig,
  vacuumZoneClean,
  vacuumSplitRoom,
  vacuumMergeRooms,
  vacuumSetMapName,
  vacuumSaveMap,
  vacuumSchedules,
  vacuumAddSchedule,
  vacuumEditSchedule,
  vacuumDelSchedule,
  vacuumDnd,
  vacuumSetDnd,
  vacuumResetConsumable,
  vacuumRemoteEnter,
  vacuumRemoteDrive,
  vacuumSystemInfo,
  vacuumHistory,
  vacuumVoices,
  vacuumVoiceStatus,
  vacuumDownloadVoice,
  vacuumZoneConfigs,
  getThermo,
  getThermoCached,
  VACUUM_MAP_PNG,
};
