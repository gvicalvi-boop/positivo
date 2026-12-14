// CLI do aspirador Xiaomi (Maria — xiaomi.vacuum.b108gl).
//   node metodos/vacuum.js status                    -> status completo
//   node metodos/vacuum.js start|pause|stop|dock|resume|find|onlySweep|mop|sweepMop
//   node metodos/vacuum.js suction 1-4               -> 1 silencio,2 basico,3 forte,4 max
//   node metodos/vacuum.js water 0-3                 -> nivel de agua do mop
//   node metodos/vacuum.js mode 1-4                  -> modo de limpeza
//   node metodos/vacuum.js sweepmop 1-4              -> 1 varre,2 passa pano,3 os dois,4 varre e depois pano
//   node metodos/vacuum.js rooms                     -> cômodos mapeados
//   node metodos/vacuum.js zones                     -> áreas restritas e paredes virtuais
//   node metodos/vacuum.js setzones '<json-restricted>' '<json-walls>'  -> sobrescreve zonas
//   node metodos/vacuum.js map [arquivo.png]         -> baixa/decodifica mapa, gera PNG
require('dotenv').config();
const v = require('../lib/vacuum');

const PROPS_CLI = { suction: 'suction', water: 'water', mode: 'mode', sweepmop: 'sweepMopType' };
(async () => {
  const [cmd, ...rest] = process.argv.slice(2);
  try {
    if (cmd === 'status' || cmd === 'rooms' || cmd === 'zones') {
      console.log(JSON.stringify(await v[cmd](), null, 1));
    } else if (cmd === 'map') {
      console.log(JSON.stringify(await v.map(rest[0] || '/tmp/vacuum-map.png'), null, 1));
    } else if (cmd === 'setzones') {
      console.log(JSON.stringify(await v.setZones(JSON.parse(rest[0]), JSON.parse(rest[1])), null, 1));
    } else if (cmd === 'roomconfigs') {
      console.log(JSON.stringify(await v.getRoomConfigs(), null, 1));
    } else if (cmd === 'zoneclean') {
      console.log(JSON.stringify(await v.zoneClean(JSON.parse(rest[0])), null, 1));
    } else if (cmd === 'splitroom') {
      console.log(JSON.stringify(await v.splitRoom(+rest[0], JSON.parse(rest[1])), null, 1));
    } else if (cmd === 'mergerooms') {
      console.log(JSON.stringify(await v.mergeRooms(JSON.parse(rest[0])), null, 1));
    } else if (cmd === 'renamemap') {
      console.log(JSON.stringify(await v.setMapName(+rest[0], rest[1]), null, 1));
    } else if (cmd === 'schedules') {
      console.log(JSON.stringify(await v.schedules(), null, 1));
    } else if (cmd === 'addschedule' || cmd === 'editschedule') {
      const fn = cmd === 'addschedule' ? v.addSchedule : v.editSchedule;
      console.log(JSON.stringify(await fn(JSON.parse(rest[0])), null, 1));
    } else if (cmd === 'delschedule') {
      console.log(JSON.stringify(await v.delSchedule(+rest[0]), null, 1));
    } else if (cmd === 'dnd') {
      console.log(JSON.stringify(await v.getDnd(), null, 1));
    } else if (cmd === 'setdnd') {
      console.log(JSON.stringify(await v.setDnd(rest[0] === '1' || rest[0] === 'true'), null, 1));
    } else if (cmd === 'resetconsumable') {
      console.log(JSON.stringify(await v.resetConsumable(rest[0]), null, 1));
    } else if (cmd === 'remote') {
      console.log(JSON.stringify(rest[0] ? await v.remoteDrive(rest[0]) : await v.remoteEnter(), null, 1));
    } else if (cmd === 'system') {
      console.log(JSON.stringify(await v.systemInfo(), null, 1));
    } else if (cmd === 'history') {
      console.log(JSON.stringify(await v.history(), null, 1));
    } else if (cmd === 'voices') {
      console.log(JSON.stringify({ voices: v.voices(), status: await v.voiceStatus() }, null, 1));
    } else if (cmd === 'voice') {
      console.log(JSON.stringify(await v.downloadVoice(rest[0]), null, 1));
    } else if (cmd === 'zoneconfigs') {
      console.log(JSON.stringify(await v.getZoneConfigs(rest[0] ? JSON.parse(rest[0]) : []), null, 1));
    } else if (cmd in v.ACTIONS) {
      console.log(cmd, '->', JSON.stringify(await v.action(cmd, rest.length ? JSON.parse(rest[0]) : undefined)));
    } else if (cmd in PROPS_CLI) {
      console.log(cmd, '=', rest[0], '->', JSON.stringify(await v.setProp(PROPS_CLI[cmd], +rest[0])));
    } else {
      console.log('comandos: status | start | pause | stop | dock | resume | find | onlySweep | mop | sweepMop');
      console.log('          suction <1-4> | water <0-3> | mode <1-4> | sweepmop <1-4>');
      console.log('          rooms | zones | setzones <json> <json> | map [png]');
      console.log('          roomconfigs | zoneclean <rects> | splitroom <id> <line> | mergerooms <ids>');
      console.log('          renamemap <id> <nome> | saveMap | schedules | addschedule|editschedule <json> | delschedule <id>');
      console.log('          dnd | setdnd <0|1> | resetconsumable <mainBrush|sideBrush|filter|mopPad>');
      console.log('          remote [up|down|left|right|stop|exit] | system | history | <ação em ACTIONS>');
      process.exit(1);
    }
  } catch (e) {
    console.error('ERRO:', e.message);
    process.exit(1);
  }
})();
