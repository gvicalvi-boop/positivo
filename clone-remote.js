// clone-remote.js — cria uma copia REAL de um remoto IR aprendido (DIY)
// dentro do app Positivo Casa Inteligente, via API mobile da Tuya.
//
// METODO (descoberto lendo o APK do Positivo 6.2.0, 2026-12-12):
// A criacao de um remoto DIY NAO usa `tuya.m.infrared.learn.save`.
// Ela usa `tuya.m.infrared.data.bind` v1.0 com postData:
//   { gwId, vender: '3', productId, irDataJSON }
// onde irDataJSON e uma STRING JSON:
//   { brandId: 0, brandName: '', cityId: 0, devName: '<nome da copia>',
//     devTypeId: 999, productId: '<mesmo>', remoteId: <timestamp em segundos>,
//     remoteName: '<nome da copia>', spId: 0, type: 1,
//     rid: <mesmo timestamp>,
//     keys: [{ id, fid, pulse, fname, fkey }, ...] }
//   - type e forcado para 1 se for 0; rid = remoteId = timestamp atual em s.
//   - cada botao de keys vem do `tuya.m.infrared.learn.get` do remoto origem:
//     id = k.id, fid = k.keyId, pulse = k.compressPulse (hex),
//     fname = k.keyName, fkey = k.key (timestamp string).
//   - o retorno do bind e o devId do novo remoto (string).
// Testado 2026-12-12: copiou "fujitsu quarto" (111 botoes) para
// "fujitsu quarto - copia" e o botao "auto 21" enviado pela copia ligou o ar.
//
// BONUS: `tuya.m.infrared.learn.save` v1.0 existe, mas grava UM botao so
// num remoto que ja existe. O campo que faltava era `learningKeyJSON`,
// uma string JSON {"id":...,"fid":...,"pulse":...,"fname":...,"fkey":...},
// com postData {gwId, learningKeyJSON, subDevId, vender:'3'}.
// Ver addButtonToRemote() abaixo.
//
// Uso: node clone-remote.js [nome-remoto-origem] [nome-da-copia]
//   ex.: node clone-remote.js "fujitsu quarto" "fujitsu quarto - copia"

const { getSession, api, findRemote } = require('./lib/positivo-client');

async function cloneRemote(sid, srcName, copyName) {
  const { gateway, remote } = await findRemote(sid, srcName);
  const gw = gateway.deviceId;
  const keys = await api('tuya.m.infrared.learn.get', { devId: gw, gwId: gw, subDevId: remote.devId, vender: '3' }, sid);
  console.log(`origem: ${srcName} | botoes: ${keys.length} | gateway: ${gateway.name}`);
  const ts = Math.floor(Date.now() / 1000);
  const irData = {
    brandId: 0, brandName: '', cityId: 0, devName: copyName, devTypeId: 999,
    productId: gateway.productId || 'lwpag3bu0faaowlj',
    remoteId: ts, remoteName: copyName, spId: 0, type: 1, rid: ts,
    keys: keys.map(k => ({ id: k.id, fid: k.keyId, pulse: k.compressPulse, fname: k.keyName, fkey: k.key })),
  };
  const postData = { gwId: gw, vender: '3', productId: irData.productId, irDataJSON: JSON.stringify(irData) };
  let newDevId = null;
  for (const action of ['tuya.m.infrared.data.bind', 'thing.m.infrared.data.bind']) {
    try {
      newDevId = await api(action, postData, sid, '1.0');
      console.log(`copia criada via ${action}: novo devId ${newDevId}`);
      break;
    } catch (e) { console.log(`${action} -> ${e.message}`); }
  }
  if (!newDevId) throw new Error('data.bind falhou nos dois prefixos');
  return newDevId;
}

// Adiciona UM botao aprendido a um remoto DIY que ja existe.
async function addButtonToRemote(sid, remoteName, button) {
  const { gateway, remote } = await findRemote(sid, remoteName);
  const learningKeyJSON = JSON.stringify({
    id: button.id, fid: button.keyId, pulse: button.compressPulse,
    fname: button.keyName, fkey: button.key,
  });
  for (const action of ['tuya.m.infrared.learn.save', 'thing.m.infrared.learn.save']) {
    try {
      const r = await api(action, { gwId: gateway.deviceId, learningKeyJSON, subDevId: remote.devId, vender: '3' }, sid, '1.0');
      console.log(`botao adicionado via ${action}:`, JSON.stringify(r));
      return r;
    } catch (e) { console.log(`${action} -> ${e.message}`); }
  }
  throw new Error('learn.save falhou nos dois prefixos');
}

if (require.main === module) {
  (async () => {
    const srcName = process.argv[2] || 'fujitsu quarto';
    const copyName = process.argv[3] || (srcName + ' - copia');
    const sid = await getSession({ quiet: true });
    await cloneRemote(sid, srcName, copyName);
    // confere se a copia apareceu
    const { listDevices, listAllRemotes } = require('./lib/positivo-client');
    const devices = await listDevices(sid, { quiet: true });
    const all = await listAllRemotes(sid, devices);
    const found = all.flatMap(g => g.remotes).find(r => r.name.trim() === copyName);
    console.log(found ? `confirmado: "${copyName}" no gateway ${found.gatewayName || ''}` : 'copia nao apareceu na listagem — confira no app');
  })().catch(e => { console.error('ERRO', e.message); process.exit(1); });
}

module.exports = { cloneRemote, addButtonToRemote };
