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
    } else if (cmd in v.ACTIONS) {
      console.log(cmd, '->', JSON.stringify(await v.action(cmd, rest.length ? JSON.parse(rest[0]) : undefined)));
    } else if (cmd in PROPS_CLI) {
      console.log(cmd, '=', rest[0], '->', JSON.stringify(await v.setProp(PROPS_CLI[cmd], +rest[0])));
    } else {
      console.log('comandos: status | start | pause | stop | dock | resume | find | onlySweep | mop | sweepMop');
      console.log('          suction <1-4> | water <0-3> | mode <1-4> | sweepmop <1-4>');
      console.log('          rooms | zones | setzones <json> <json> | map [png]');
      process.exit(1);
    }
  } catch (e) {
    console.error('ERRO:', e.message);
    process.exit(1);
  }
})();
