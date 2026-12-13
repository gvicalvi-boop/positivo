// Move gateway sala e Fujitsu sala para "Sala de estar" via
// thing.m.device.relation.save v1.0 {bizId, bizType:6, parentId, parentType:4}
// Formato exato extraído do APK (OooO0Oo.OooO0OO): bizId=devId, bizType=6 (DEVICE),
// parentId=roomId, parentType=4 (ROOM).
// Uso: node move-room3.js
const { getSession, api } = require('./positivo');

const GID = 34967370;
const SALA_ESTAR_ID = 44658620;
const GW_ID = '46077163500291bda9f9';
const FUJITSU_SALA_ID = 'eba7a286731d0b11f5zkop';

async function roomOf(sid, devId) {
  const tree = await api('thing.m.my.group.device.relation.list', null, sid, { gid: GID });
  for (const room of tree['4'] || []) {
    const devs = (room.children && room.children['6']) || [];
    if (devs.some((d) => d.id === devId)) return room.id;
  }
  return null;
}

async function move(sid, label, devId) {
  console.log(`\n== MOVE ${label} ==`);
  try {
    const r = await api(
      'thing.m.device.relation.save',
      { bizId: devId, bizType: 6, parentId: SALA_ESTAR_ID, parentType: 4 },
      sid
    );
    console.log('resposta:', JSON.stringify(r));
  } catch (e) {
    console.log('ERRO:', e.message);
    return false;
  }
  const room = await roomOf(sid, devId);
  console.log(`${label} agora em: ${room || '(nenhum ambiente)'}`);
  return room === SALA_ESTAR_ID;
}

async function main() {
  const sid = await getSession({ quiet: true });
  console.log('ANTES — gateway:', (await roomOf(sid, GW_ID)) || '(nenhum)');
  console.log('ANTES — fujitsu sala:', (await roomOf(sid, FUJITSU_SALA_ID)) || '(nenhum)');

  const okGw = await move(sid, 'gateway sala', GW_ID);
  const okFj = await move(sid, 'fujitsu sala', FUJITSU_SALA_ID);

  console.log('\n== RESULTADO ==');
  console.log('gateway sala:', okGw ? 'NA SALA DE ESTAR ✅' : 'NÃO moveu ❌');
  console.log('fujitsu sala:', okFj ? 'NA SALA DE ESTAR ✅' : 'NÃO moveu ❌');
}

main().catch((e) => { console.error('❌', e.message); process.exit(1); });
