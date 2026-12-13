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
  resume: [6, 1], find: [6, 6],
  remote: [6, 2], remoteUp: [6, 9], remoteLeft: [6, 10], remoteRight: [6, 11],
  remoteDown: [6, 12], remoteStop: [6, 13], remoteExit: [6, 14], stopAndDock: [6, 15],
  // Gerenciar mapas permanentes (params: [{piid:6,value:mapId}] ou [{piid:7,value:nome}])
  setMap: [7, 3], deleteMap: [7, 2], saveMap: [7, 4], autoPartition: [7, 5],
  cleanPermanentMap: [7, 1],
};
const PROPS = {
  suction: [2, 8], water: [2, 9], mode: [2, 16], sweepMopType: [2, 3],
  cleanTimes: [2, 7], edgeSwing: [2, 17], edgeSweepFreq: [2, 18],
  carpetMethod: [2, 20], carpetDiscriminate: [2, 21], volume: [4, 2],
  carpetBoost: [6, 6], carpetAvoidance: [6, 7], sweepBreakSwitch: [6, 11],
};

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
  const [list, active] = await Promise.all([run(['get', '7', '5']), run(['get', '7', '6'])]);
  const arr = JSON.parse(list[0].value || '{}').map_array || [];
  return {
    activeId: active[0]?.value,
    maps: arr.map((m) => ({ id: m.map_id, name: (m.map_name || '').trim(), objName: m.obj_name })),
  };
}
const setMap = (id) => action('setMap', [{ piid: 6, value: id }]);
const deleteMap = (id) => action('deleteMap', [{ piid: 6, value: id }]);

// Limpeza por cômodo: siid2/aiid13, param piid13 = '{"room":[id,...]}'
// (formato confirmado no b108gl — hass-xiaomi-miot#2037 e teste ao vivo).
const cleanRooms = (ids) =>
  run(['action', '2', '13', JSON.stringify([{ piid: 13, value: JSON.stringify({ room: ids }) }])]);

// Renomeia/configura cômodo: siid2/aiid10, piid14 = '{"room_attrs":[{...}]}'.
// Campos seguem o schema de prop 6.10; omissos mantêm defaults do firmware.
const setRoomAttrs = (attrs) =>
  run(['action', '2', '10', JSON.stringify([{ piid: 14, value: JSON.stringify({ room_attrs: attrs }) }])]);
const renameRoom = (id, name) =>
  setRoomAttrs([{ id, room_name: name }]);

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

module.exports = { status, rooms, zones, map, maps, setMap, deleteMap, action, setProp, setZones, setZonesSimple, zoneFromRect, where, cleanRooms, setRoomAttrs, renameRoom, ACTIONS, PROPS, run };
