// Wrapper Node -> ponte python-miio do aspirador Xiaomi (Maria, xiaomi.vacuum.b108gl).
// Requer VACUUM_IP/VACUUM_TOKEN/VACUUM_DID no .env e sessão micloud em
// storage/micloud-session.pkl (só usada para baixar o mapa da nuvem).
const { execFile } = require('child_process');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const BRIDGE = path.join(__dirname, 'vacuum-bridge.py');

const ACTIONS = {
  start: [2, 1], stop: [2, 2], onlySweep: [2, 3], mop: [2, 4], sweepMop: [2, 5],
  pause: [2, 6], dock: [3, 1],
  resume: [6, 1], find: [6, 6],
  remote: [6, 2], remoteUp: [6, 9], remoteLeft: [6, 10], remoteRight: [6, 11],
  remoteDown: [6, 12], remoteStop: [6, 13], remoteExit: [6, 14], stopAndDock: [6, 15],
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

module.exports = { status, rooms, zones, map, action, setProp, setZones, setZonesSimple, zoneFromRect, ACTIONS, PROPS, run };
