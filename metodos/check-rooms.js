// Estado atual: casa e ambiente (room) do gateway sala e do Fujitsu sala.
// Uso: node check-rooms.js
const { getSession, api } = require('./positivo');

const GW_ID = '46077163500291bda9f9'; // Smart Controle Universal sala
const FUJITSU_SALA_ID = 'eba7a286731d0b11f5zkop'; // Fujitsu sala

async function main() {
  const sid = await getSession({ quiet: true });

  const homes = await api('tuya.m.location.list', null, sid);
  console.log('== CASAS ==');
  for (const h of homes) {
    console.log(`- ${h.name} | id=${h.id} groupId=${h.groupId} gid=${h.gid}`);
  }

  console.log('\n== DEVICE.GET gateway sala ==');
  const gw = await api('tuya.m.device.get', { devId: GW_ID }, sid);
  console.log(JSON.stringify(gw, null, 2));

  console.log('\n== DEVICE.GET Fujitsu sala ==');
  const fj = await api('tuya.m.device.get', { devId: FUJITSU_SALA_ID }, sid);
  console.log(JSON.stringify(fj, null, 2));

  // Lista de ambientes da CasaGL via thing.m.room.list (gid como query param)
  console.log('\n== ROOMS CasaGL (thing.m.room.list, gid query) ==');
  try {
    const rooms = await api('thing.m.room.list', null, sid, { gid: 34967370 });
    console.log(JSON.stringify(rooms, null, 2));
  } catch (e) {
    console.log('ERRO:', e.message);
  }
}

main().catch((e) => { console.error('❌', e.message); process.exit(1); });
