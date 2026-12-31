// Wrapper Node -> ponte python-miio do aspirador Xiaomi (Maria, xiaomi.vacuum.b108gl).
// Requer VACUUM_IP/VACUUM_TOKEN/VACUUM_DID no .env e sessão micloud em
// storage/micloud-session.pkl (só usada para baixar o mapa da nuvem).
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const BRIDGE = path.join(__dirname, 'vacuum-bridge.py');

const ACTIONS = {
  start: [2, 1], stop: [2, 2], onlySweep: [2, 3], mop: [2, 4], sweepMop: [2, 5],
  pause: [2, 6], dock: [3, 1],
  setZone: [2, 9], getRoomConfigs: [2, 8], setRoomConfigs: [2, 10],
  splitRoom: [2, 11], mergeRooms: [2, 12], roomSweep: [2, 13], buildMap: [2, 14],
  resume: [6, 1], find: [6, 6],
  remote: [6, 2], remoteUp: [6, 9], remoteLeft: [6, 10], remoteRight: [6, 11],
  remoteDown: [6, 12], remoteStop: [6, 13], remoteExit: [6, 14], stopAndDock: [6, 15],
  addOrderClean: [6, 3], editOrderClean: [6, 4], delOrderClean: [6, 5],
  customSweep: [6, 7], tryListen: [6, 8], getSystemInfo: [6, 16], uploadLog: [6, 17],
  getZoneConfigs: [2, 7], downloadVoice: [14, 1], voiceStatus: [14, 2],
  // Gerenciar mapas permanentes (params: [{piid:6,value:mapId}] ou [{piid:7,value:nome}])
  cleanPermanentMap: [7, 1], deleteMap: [7, 2], setMap: [7, 3], saveMap: [7, 4],
  autoPartition: [7, 5], setMapName: [7, 6], cleanHistory: [7, 7],
  setMapControl: [7, 8], getHistoryMap: [7, 9],
  // Consumíveis (reset de vida útil)
  resetMainBrush: [8, 1], resetSideBrush: [9, 1], resetFilter: [10, 1], resetMopPad: [11, 1],
};
const PROPS = {
  suction: [2, 8], water: [2, 9], mode: [2, 16], sweepMopType: [2, 3],
  cleanTimes: [2, 7], edgeSwing: [2, 17], edgeSweepFreq: [2, 18],
  carpetMethod: [2, 20], carpetDiscriminate: [2, 21], volume: [4, 2],
  alarm: [4, 1], lock: [5, 1],
  carpetBoost: [6, 6], carpetAvoidance: [6, 7], sweepBreakSwitch: [6, 11],
  dndSwitch: [6, 3], dndTime: [6, 4], sweepType: [2, 4], mapControlSwitch: [7, 9],
};

// Pacotes de voz do b108gl (extraído do plugin RN v65 — CDN estável).
const VOICE_LIST = [
  { code: 'BR_PT', title: 'Português (Brasil)', url: 'https://cdn.awsde0-fusion.fds.api.mi-img.com/xiaomi.vacuum.b108gl/audio/BR_PT.tar.gz', md5: '6d9443414c9c4f629a3310ea3f04d8d5' },
  { code: 'EN', title: 'English', url: 'https://cdn.awsde0-fusion.fds.api.mi-img.com/xiaomi.vacuum.b108gl/audio/English.tar.gz', md5: '74d2b35f7f05ecf78fae9c1af5016bfd' },
  { code: 'ES', title: 'Español', url: 'https://cdn.awsde0-fusion.fds.api.mi-img.com/xiaomi.vacuum.b108gl/audio/ES.tar.gz', md5: 'bc1bb3aeb32a75a68691edf249ce734c' },
  { code: 'FR', title: 'Français', url: 'https://cdn.awsde0-fusion.fds.api.mi-img.com/xiaomi.vacuum.b108gl/audio/FR.tar.gz', md5: '31b6ed7ab5b8d98fbba3c374a6b0bb8f' },
  { code: 'DE', title: 'Deutsch', url: 'https://cdn.awsde0-fusion.fds.api.mi-img.com/xiaomi.vacuum.b108gl/audio/DE.tar.gz', md5: '19e90f00d1950c5009d452855efa3f3e' },
  { code: 'IT', title: 'Italiano', url: 'https://cdn.awsde0-fusion.fds.api.mi-img.com/xiaomi.vacuum.b108gl/audio/IT.tar.gz', md5: '33458e7f2b2acb03000fa00ea71ea48d' },
  { code: 'RU', title: 'Русский', url: 'https://cdn.awsde0-fusion.fds.api.mi-img.com/xiaomi.vacuum.b108gl/audio/RU.tar.gz', md5: 'f48a52b79e5d275325d429abb861958b' },
  { code: 'PL', title: 'Polski', url: 'https://cdn.awsde0-fusion.fds.api.mi-img.com/xiaomi.vacuum.b108gl/audio/PL.tar.gz', md5: '1eec04cf828a2ae0f55f6e9a751f4328' },
  { code: 'TR', title: 'Türkçe', url: 'https://cdn.awsde0-fusion.fds.api.mi-img.com/xiaomi.vacuum.b108gl/audio/TR.tar.gz', md5: '2bb1dcb73383f6d289d1589ef481af49' },
  { code: 'TH', title: 'ไทย', url: 'https://cdn.awsde0-fusion.fds.api.mi-img.com/xiaomi.vacuum.b108gl/audio/TH.tar.gz', md5: '2b6c80da3eeed73cf8efff2e113903bb' },
  { code: 'CN', title: '普通话', url: 'https://cdn.awsde0-fusion.fds.api.mi-img.com/xiaomi.vacuum.b108gl/audio/CN.tar.gz', md5: '7851b1b635054a2c0ed4012591869579' },
  { code: 'CN_T', title: '普通話（台灣）', url: 'https://cdn.awsde0-fusion.fds.api.mi-img.com/xiaomi.vacuum.b108gl/audio/CN_T.tar.gz', md5: '99bbc98fd1fe05fdb968a010e99179ec' },
  { code: 'CN_Y', title: '粤语', url: 'https://cdn.awsde0-fusion.fds.api.mi-img.com/xiaomi.vacuum.b108gl/audio/CN_Y.tar.gz', md5: 'df221a84be0f3cd29e70909148c31a32' },
  { code: 'KR', title: '한국어', url: 'https://cdn.awsde0-fusion.fds.api.mi-img.com/xiaomi.vacuum.b108gl/audio/KR.tar.gz', md5: 'a0d6c6f92c7355e9af2ed9afe4e80e8d' },
  { code: 'NL', title: 'Nederlands', url: 'https://cdn.awsde0-fusion.fds.api.mi-img.com/xiaomi.vacuum.b108gl/audio/NL.tar.gz', md5: 'c3d60e8b11a7b8cbf33f2cfef3ff2b43' },
];

function run(args, timeoutMs = 90000) {
  return new Promise((resolve, reject) => {
    execFile('python3', [BRIDGE, ...args], {
      env: { ...process.env },
      timeout: timeoutMs,
      maxBuffer: 10 * 1024 * 1024,
    }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`${err.message} ${stderr.slice(-300)}`));
      try { resolve(JSON.parse(stdout.trim().split('\n').pop())); }
      catch { reject(new Error('saída inválida da ponte: ' + stdout.slice(-300))); }
    });
  });
}

const status = () => run(['status']);

// "Voltar pra base": ocupado (limpando 4 / pausado 5 / remoto 7 / mapeando 9)
// o app usa stop-and-gocharge (siid6/aiid15) — nunca start-charge direto.
// Mandar 3.1 em plena faxina aborta a navegação: o robô perde a posição,
// fica "relocalizando" e sai batendo nos móveis (visto ao vivo).
const dock = async () => {
  const st = await status();
  // Status ilegível (LAN falhando)? Assume ocupado — 6.15 é seguro em
  // qualquer estado; 3.1 errado é o que derruba a navegação.
  const busy = st.status == null || [4, 5, 7, 9].includes(st.status);
  return { busy, ...(await action(busy ? 'stopAndDock' : 'dock')) };
};

const rooms = () => run(['rooms']);
const zones = () => run(['zones']);
const map = (pngPath) => run(['map', pngPath || '']);
const action = (name, params) => run(['action', ...ACTIONS[name].map(String), ...(params ? [JSON.stringify(params)] : [])]);
const setProp = (name, value) => run(['set', ...PROPS[name].map(String), String(value)]);
const setZones = (restricted, walls) => run(['setzones', JSON.stringify(restricted), JSON.stringify(walls)]);

// Schemas validados no b108gl (escrita só via nuvem prop/set — local dá timeout):
//   piid11 áreas: {"forbidden_regions":[{"id":N,"fb_attr":1,"fb_point":[8 coords]}]}
//   piid12 paredes: {"restricted_walls":[{"id":N,"wall_points":[x1,y1,x2,y2]}]}
// fb_point = polígono (x,y por vértice); fb_attr 1 = área restrita de aspiração.
const zoneFromRect = (x1, y1, x2, y2, fbAttr = 1, id = 0) => ({
  id,
  fb_attr: fbAttr,
  fb_point: [Math.min(x1, x2), Math.min(y1, y2), Math.min(x1, x2), Math.max(y1, y2),
             Math.max(x1, x2), Math.max(y1, y2), Math.max(x1, x2), Math.min(y1, y2)],
});

// Convenience: restrictedRects [[x1,y1,x2,y2],...], wallLines [[x1,y1,x2,y2],...]
// null em qualquer campo = não altera esse lado.
const setZonesSimple = (restrictedRects, wallLines) => {
  const restricted = restrictedRects == null ? null
    : { forbidden_regions: restrictedRects.map((r, i) => zoneFromRect(...r, 1, i)) };
  const walls = wallLines == null ? null
    : { restricted_walls: wallLines.map((w, i) => ({ id: i, wall_points: w })) };
  return run(['setzones', JSON.stringify(restricted), JSON.stringify(walls)]);
};

// Lista mapas permanentes (prop 7.5) + id do ativo (prop 7.6).
async function maps() {
  const [list, active] = await Promise.all([run(['getany', '7', '5']), run(['getany', '7', '6'])]);
  let arr = [];
  try { arr = JSON.parse(list || '{}').map_array || []; } catch { /* resposta não-JSON */ }
  return {
    activeId: active,
    maps: arr.map((m) => ({ id: m.map_id, name: (m.map_name || '').trim(), objName: m.obj_name })),
  };
}
const setMap = (id) => action('setMap', [{ piid: 6, value: id }]);
const deleteMap = (id) => action('deleteMap', [{ piid: 6, value: id }]);

// Limpeza por cômodo: siid2/aiid13, in=[{piid:13, value:'{"room":[ids]}'}]
// (formato spec — piid13 = vacuum-room-ids). Validado ao vivo: local retorna
// code 0 e o robô entra em sweepType 8 "cômodo selecionado".
// String crua posicional NÃO funciona: local dá timeout/-9999 e nuvem ACKa
// (code 0) sem executar nada. Depois confirma pelo status — ACK != sair.
const cleanRooms = async (ids) => {
  const res = await run(['action', '2', '13',
    JSON.stringify([{ piid: 13, value: JSON.stringify({ room: ids }) }])]);
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 3000));
    const [st, sweepType] = await Promise.all([run(['getany', '2', '1']), run(['getany', '2', '4'])]);
    // sweepType 8 = "cômodo selecionado"; status 4 = limpando.
    if (sweepType === 8 || st === 4) return { ...res, started: true, sweepType, status: st };
  }
  return { ...res, started: false };
};

// Renomeia/configura cômodo: siid2/aiid10, piid14 = '{"room_attrs":[{...}]}'.
// ATENÇÃO: enviar a lista COMPLETA de room_attrs — uma linha parcial sobrescreve
// a tabela inteira (visto ao vivo: perdeu todos os outros nomes).
const setRoomAttrs = (attrs) =>
  run(['action', '2', '10', JSON.stringify([{ piid: 14, value: JSON.stringify({ room_attrs: attrs }) }])]);
// Rename vai por setRoomConfig (declarada abaixo): regrava a tabela INTEIRA,
// nunca uma linha solta — linha parcial apaga os outros cômodos.
const renameRoom = (id, name) => setRoomConfig(id, { room_name: name });

// Configs de cômodo via ação (mais robusto que prop 6.10 read-only).
// Saída: JSON {"version":2,"room_attrs":[...]} ou lista simples.
const getRoomConfigs = async () => {
  const res = await run(['action', '2', '8', JSON.stringify([{ piid: 13, value: JSON.stringify({ room: [] }) }])]);
  const out = res?.result?.out?.[0]?.value ?? res?.out?.[0] ?? res;
  try { return JSON.parse(out); } catch { return out; }
};

// Altera config de um cômodo (fan_level, water_level, clean_times, mop_mode, on).
// Lê a tabela inteira, aplica o patch no cômodo e regrava TODAS as linhas —
// a action substitui a tabela, linha parcial apaga os outros cômodos.
const setRoomConfig = async (roomId, patch) => {
  const cfg = await getRoomConfigs();
  let rows = cfg?.room_attrs || cfg;
  if (!Array.isArray(rows)) throw new Error('room_attrs inesperado: ' + JSON.stringify(cfg).slice(0, 200));
  let attrs;
  if (Array.isArray(rows[0])) {
    // version 2: primeira linha é o cabeçalho
    const hdr = rows[0];
    attrs = rows.slice(1).map((r) => Object.fromEntries(r.map((v, i) => [hdr[i], v])));
  } else {
    attrs = rows;
  }
  const room = attrs.find((a) => a.id === roomId);
  if (!room) throw new Error(`cômodo ${roomId} não encontrado (${attrs.map((a) => a.id)})`);
  Object.assign(room, patch);
  return setRoomAttrs(attrs);
};

// Faxina por zona retangular: siid2/aiid9, piid10.
// rects: [[x1,y1,x2,y2],...] (pode mandar várias). blocks_attr 0 = limpar zona.
const zoneClean = (rects) =>
  run(['action', '2', '9', JSON.stringify([{ piid: 10, value: JSON.stringify({ blocks_region: rects.flat(), blocks_attr: 0 }) }])]);

// Divide cômodo: siid2/aiid11 — plugin: {"split_point":[x1,y1,x2,y2],"room_id":N}
const splitRoom = (roomId, [x1, y1, x2, y2]) =>
  run(['action', '2', '11', JSON.stringify([{ piid: 15, value: JSON.stringify({ split_point: [x1, y1, x2, y2], room_id: roomId }) }])]);

// Funde cômodos: siid2/aiid12 — plugin: {"merge_roomids":[id1,id2]}
const mergeRooms = (roomIds) =>
  run(['action', '2', '12', JSON.stringify([{ piid: 15, value: JSON.stringify({ merge_roomids: roomIds }) }])]);

// Renomeia mapa permanente: siid7/aiid6 — plugin: {"map_id":N,"map_name":"x"}
const setMapName = (mapId, name) =>
  run(['action', '7', '6', JSON.stringify([{ piid: 7, value: JSON.stringify({ map_id: mapId, map_name: name }) }])]);

// Persiste edições de mapa no arquivo permanente (out==0 = ok).
// O firmware só aceita com o robô parado: plugin chama STOP_SWEEPING/PAUSE antes.
const saveMap = () => action('saveMap');

// Agendamentos (order-clean): leitura em prop 6.5; CRUD via ações 6.3/4/5
// com piid12 (common-params) = JSON do agendamento.
const schedules = async () => {
  const v = await run(['getany', '6', '5']);
  try { return JSON.parse(v); } catch { return v; }
};
const addSchedule = (sched) =>
  run(['action', '6', '3', JSON.stringify([{ piid: 12, value: JSON.stringify(sched) }])]);
const editSchedule = (sched) =>
  run(['action', '6', '4', JSON.stringify([{ piid: 12, value: JSON.stringify(sched) }])]);
const delSchedule = (id) =>
  run(['action', '6', '5', JSON.stringify([{ piid: 12, value: JSON.stringify({ id }) }])]);

// Não perturbe: piid3 switch bool, piid4 janela de tempo.
const setDnd = (on) => setProp('dndSwitch', on);
const getDnd = () => Promise.all([run(['getany', '6', '3']), run(['getany', '6', '4'])]);

// Reset de consumíveis (vida útil volta a 100%).
const resetConsumable = (which) => {
  const a = { mainBrush: 'resetMainBrush', sideBrush: 'resetSideBrush', filter: 'resetFilter', mopPad: 'resetMopPad' }[which];
  if (!a) throw new Error(`consumível desconhecido: ${which} (mainBrush|sideBrush|filter|mopPad)`);
  return action(a);
};

// Controle remoto manual: entra em modo remote e dirige. dirs: up|down|left|right|stop|exit.
const remoteDrive = (dir) => {
  const a = { up: 'remoteUp', down: 'remoteDown', left: 'remoteLeft', right: 'remoteRight', stop: 'remoteStop', exit: 'remoteExit' }[dir];
  if (!a) throw new Error(`direção desconhecida: ${dir} (up|down|left|right|stop|exit)`);
  return action(a);
};
const remoteEnter = () => action('remote');

// Info de sistema (bateria/mapa/fw) via siid6/aiid16.
const systemInfo = async () => {
  const res = await action('getSystemInfo');
  const out = res?.result?.out?.[0]?.value ?? res?.out?.[0] ?? res;
  try { return JSON.parse(out); } catch { return out; }
};

// Histórico de limpezas: prop 7.3 (clean-record) + ação 7.7 retorna linhas.
const history = async () => {
  const rec = await run(['getany', '7', '3']);
  try { return JSON.parse(rec); } catch { return rec; }
};

// Vozes: action 14.1 download-voice, in posicional = [nome, url, md5]
// (como o plugin chama: doAction(DOWNLOAD_VOICE, [voice, item.url, item.md5])).
const downloadVoice = (code) => {
  const v = VOICE_LIST.find((x) => x.code === code);
  if (!v) throw new Error(`voz desconhecida: ${code} (${VOICE_LIST.map((x) => x.code).join(', ')})`);
  return run(['action', '14', '1', JSON.stringify([v.code, v.url, v.md5])]);
};
// Status da voz: out = [target_voice, cur_voice, download_status, download_progress]
const voiceStatus = async () => {
  const res = await action('voiceStatus');
  const out = res?.result?.out ?? res?.out ?? res;
  if (Array.isArray(out)) {
    return { target_voice: out[0], cur_voice: out[1], download_status: out[2], download_progress: out[3] };
  }
  return out;
};
const voices = () => VOICE_LIST;

// Config de zonas (repetições por zona): action 2.7, in=[13] zone ids.
const getZoneConfigs = (zoneIds = []) =>
  run(['action', '2', '7', JSON.stringify([JSON.stringify({ zone: zoneIds })])]);

// Posição atual -> cômodo, resolvendo no grid cacheado (escrito por `map`).
// O arquivo de mapa não baixa enquanto o robô limpa, mas a posição responde sempre.
const GRID_CACHE = path.join(__dirname, '..', 'storage', 'vacuum-map-grid.json');
const where = async () => {
  const st = await status();
  const out = { status: st.statusLabel, position: st.position, room: null };
  if (st.docked) { out.room = 'na base'; return out; }
  const pos = st.position;
  if (!pos) return out;
  try {
    const cache = JSON.parse(fs.readFileSync(GRID_CACHE));
    const [ox, oy] = cache.origin;
    const cx = Math.floor((pos.x - ox) / cache.resolution);
    const cy = Math.floor((pos.y - oy) / cache.resolution);
    const grid = Buffer.from(cache.grid, 'base64');
    const v = (cx >= 0 && cy >= 0 && cx < cache.width && cy < cache.height)
      ? grid[cy * cache.width + cx] : 0;
    const [dx, dy] = cache.dock || [null, null];
    const nearDock = dx != null && Math.hypot(pos.x - dx, pos.y - dy) < 400;
    const room = (cache.rooms || []).find((r) => r.gridId === v);
    // Sub-regiões nomeadas (ex.: lavanderia dentro do "Cozinha e entrada") —
    // o mapa do robô funde cômodos sem porta fechada num room só.
    const sub = (cache.subRooms || []).find((s) => {
      const [x1, y1, x2, y2] = s.rect;
      return pos.x >= x1 && pos.x <= x2 && pos.y >= y1 && pos.y <= y2;
    });
    const override = (cache.nameOverrides || {})[String(v)];
    const base = room ? (override || room.name || `cômodo ${room.id}`) : null;
    out.mapId = cache.mapId;
    out.room = nearDock ? 'na base' : sub ? `${sub.name} (${base || 'fora do mapa'})` : base;
    out.gridId = v;
  } catch {
    out.cacheError = 'mapa ainda não cacheado (gerar via GET /api/vacuum/map)';
  }
  return out;
};

module.exports = { status, dock, rooms, zones, map, maps, setMap, deleteMap, action, setProp, setZones, setZonesSimple, zoneFromRect, where, cleanRooms, setRoomAttrs, setRoomConfig, renameRoom, getRoomConfigs, zoneClean, splitRoom, mergeRooms, setMapName, saveMap, schedules, addSchedule, editSchedule, delSchedule, setDnd, getDnd, resetConsumable, remoteEnter, remoteDrive, systemInfo, history, downloadVoice, voiceStatus, voices, getZoneConfigs, ACTIONS, PROPS, VOICE_LIST, run };
