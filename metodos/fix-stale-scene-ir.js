// Repara ações IR de cenas que embutem frame desatualizado do botão.
// Cena irIssue carrega o frame no executorProperty['7'] — quando o botão
// é recriado/remendado (power bit, sensor, frame novo), a cena fica velha.
// Uso: node metodos/fix-stale-scene-ir.js [--apply]
//   sem --apply: só relatório (FRAME_STALE / BOTAO_NAO_EXISTE / REMOTE_MORTO)
//   com --apply: regrava exec.7 = frame atual do botão (casa por keyId, senão keyName)
const { getSession } = require('../positivo');
const { api } = require('../lib/positivo-client');
const scenes = require('../lib/scenes');
const svc = require('../lib/service');

const APPLY = process.argv.includes('--apply');
const IR_VENDOR = 3;

const b64 = (cp) => {
  let h = BigInt('0x' + cp).toString(16);
  if (h.length % 2) h = '0' + h;
  return Buffer.from(h, 'hex').toString('base64');
};

async function remoteButtons(sid, gatewayId, remoteId) {
  const rec = await api('tuya.m.infrared.record.get',
    { devId: remoteId, gwId: remoteId, subDevId: remoteId, vender: IR_VENDOR }, sid);
  if (rec?.exts && JSON.parse(rec.exts).study === 1)
    return api('tuya.m.infrared.learn.get',
      { devId: gatewayId, gwId: gatewayId, subDevId: remoteId, vender: IR_VENDOR }, sid);
  const kd = await api('tuya.m.infrared.keydata.get',
    { devId: rec.devId, devTypeId: String(rec.devTypeId), gwId: rec.gwId, remoteId: String(rec.remoteId), vender: IR_VENDOR }, sid);
  return kd.compressPulseList || [];
}

(async () => {
  const sid = await getSession({ quiet: true });
  const remotes = {};
  const all = await svc.getRemotes();
  for (const g of all.gateways)
    for (const r of g.remotes)
      remotes[r.deviceId] = { name: r.name, buttons: await remoteButtons(sid, g.deviceId, r.deviceId) };

  const allScenes = await scenes.listScenes(sid);
  const stale = [];
  for (const s of allScenes) {
    let bean;
    try { bean = await scenes.getSceneDetail(sid, s.gid, s.ruleId); } catch { continue; }
    (bean.actions || []).forEach((a, i) => {
      if (!(a.actionExecutor || '').startsWith('irIssue')) return;
      const e = a.extraProperty || {};
      const t = remotes[a.entityId];
      if (!t) return console.log(`REMOTE_MORTO  ${s.name} -> ${a.entityName} keyName=${e.keyName}`);
      const btn = t.buttons.find((b) => String(b.keyId ?? b.key) === String(e.keyId)) ||
                  t.buttons.find((b) => (b.keyName || b.key || '').trim().toLowerCase() === (e.keyName || '').trim().toLowerCase());
      if (!btn) return console.log(`SEM_BOTAO     ${s.name} -> ${t.name} keyId=${e.keyId} keyName=${e.keyName}`);
      if (!btn.compressPulse) return; // template key especial (power_off, ir_ac_self_def...)
      if (a.executorProperty?.['7'] && a.executorProperty['7'] !== b64(btn.compressPulse)) {
        console.log(`FRAME_STALE   ${s.name} -> ${t.name} keyId=${e.keyId} keyName=${e.keyName}`);
        stale.push({ bean, action: a, btn, gid: s.gid, name: s.name });
      }
    });
  }
  if (!APPLY) { console.log(`\n${stale.length} ações stale. Rode com --apply pra corrigir.`); return; }
  const saved = new Set();
  for (const { bean, action, btn, gid, name } of stale) {
    action.executorProperty['7'] = b64(btn.compressPulse);
    action.extraProperty.keyId = btn.keyId ?? btn.key;
    action.extraProperty.keyName = btn.keyName || btn.key;
    const key = bean.ruleId || bean.id;
    if (!saved.has(key)) {
      await api('thing.m.linkage.rule.save', { ruleExpr: bean }, sid, { gid });
      saved.add(key);
      console.log('salvo:', name);
    }
  }
  console.log(`${saved.size} cenas regravadas, ${stale.length} ações corrigidas.`);
})();
