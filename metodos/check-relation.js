// Salva a árvore de relações da CasaGL e confirma onde estão gateway sala e Fujitsu sala.
// Uso: node check-relation.js
const fs = require('fs');
const { getSession, api } = require('./positivo');

const GID = 34967370;
const GW_ID = '46077163500291bda9f9';
const FUJITSU_SALA_ID = 'eba7a286731d0b11f5zkop';
const FUJITSU_QUARTO_ID = 'eb3bb7365141d1acc31wqv';

async function main() {
  const sid = await getSession({ quiet: true });
  const tree = await api('thing.m.my.group.device.relation.list', null, sid, { gid: GID });
  fs.writeFileSync('/tmp/casagl-relation.json', JSON.stringify(tree, null, 2));
  const s = JSON.stringify(tree);

  const rooms = await api('thing.m.room.list', null, sid, { gid: GID });
  const roomById = {};
  for (const r of rooms) roomById[String(r.id)] = r.name.trim();

  console.log('== ÁRVORE (resumo por ambiente) ==');
  // estrutura: tree["4"] = lista de ambientes; cada um tem children {"6": [devices]}
  for (const room of tree['4'] || []) {
    const devs = (room.children && room.children['6']) || [];
    console.log(`- ${roomById[room.id] || room.id} (id ${room.id}): ${devs.map((d) => d.id).join(', ') || '(vazio)'}`);
  }

  console.log('\n== PRESENÇA DOS IDS NA ÁRVORE ==');
  for (const id of [GW_ID, FUJITSU_SALA_ID, FUJITSU_QUARTO_ID]) {
    console.log(`${id}: ${s.includes(id) ? 'PRESENTE' : 'AUSENTE'}`);
  }

  // em qual ambiente está cada id (se presente)
  for (const room of tree['4'] || []) {
    const devs = (room.children && room.children['6']) || [];
    for (const d of devs) {
      if ([GW_ID, FUJITSU_SALA_ID, FUJITSU_QUARTO_ID].includes(d.id)) {
        console.log(`${d.id} está em ${roomById[room.id]} (${room.id})`);
      }
    }
  }
}

main().catch((e) => { console.error('❌', e.message); process.exit(1); });
