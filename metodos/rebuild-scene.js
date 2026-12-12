// Reconstrói a ação IR de uma cena (regra) cuja ação foi apagada quando o
// remoto antigo foi excluído. Usa o pulso corrigido (sensor off) do arquivo
// fujitsu-quarto-botoes-sensor-off.json e o remoto novo "fujitsu quarto".
// Uso: node rebuild-scene.js <ruleId> <nome-do-botao> [nome-exibicao]
//   ex.: node rebuild-scene.js vwrqP68bj9RjCX2F aq21
const fs = require('fs');
const { getSession, api } = require('./lib/positivo-client');
const NEW_DEVID = 'eb3bb7365141d1acc31wqv';
const NEW_REMOTE_ID = 1797047874;
const GW = '05004868483fda7192be';
const GID = 34967370;
function norm(s) { return (s || '').trim().toLowerCase(); }
(async () => {
  const [ruleId, buttonName, displayName] = process.argv.slice(2);
  if (!ruleId || !buttonName) { console.error('uso: node rebuild-scene.js <ruleId> <botao> [exibicao]'); process.exit(1); }
  const sid = await getSession({ quiet: true });
  const keys = JSON.parse(fs.readFileSync('/tmp/fujitsu-novo-keys.json', 'utf8'));
  const key = keys[norm(buttonName)];
  if (!key) { console.error('botao nao achado no remoto novo:', buttonName); process.exit(1); }
  const src = JSON.parse(fs.readFileSync('/home/hatch/workspace/positivo/fujitsu-quarto-botoes-sensor-off.json', 'utf8'));
  const btn = src.botoes.find(b => norm(b.nome) === norm(buttonName));
  if (!btn) { console.error('botao nao achado no arquivo corrigido:', buttonName); process.exit(1); }
  const pulse = btn.dps['7'];
  const detail = await api('thing.m.linkage.rule.detail.find', { ruleId }, sid, { gid: GID });
  console.log(`cena "${detail.name}" (id ${detail.id}) | acoes atuais: ${(detail.actions || []).length}`);
  const action = {
    actionDisplayNew: { [String(key.keyId)]: [displayName || buttonName, ''] },
    actionExecutor: 'irIssueVii',
    actionStrategy: 'repeat',
    attribute: 0,
    devDelMark: false,
    enabled: true,
    entityId: NEW_DEVID,
    entityName: 'fujitsu quarto',
    executorProperty: { '1': 'study_key', '3': '', '7': pulse, '10': 300, '13': 3 },
    executorPropertyKeyOrder: ['1', '13', '3', '7', '10'],
    extraProperty: { devTypeId: '999', gwId: GW, keyId: String(key.keyId), keyName: buttonName, remoteId: NEW_REMOTE_ID, vender: '3' },
    offGwSync: false,
    orderNum: 1,
    pid: 'X54enXVZyZCvH0Ar',
    ruleId,
    status: true,
  };
  const payload = { ...detail, actions: [...(detail.actions || []), action] };
  // Formato real do app (APK: SceneBusiness.saveScene): acao
  // thing.m.linkage.rule.save v5.0, postData {ruleExpr: <regra>}, gid na query.
  const res = await api('thing.m.linkage.rule.save', { ruleExpr: payload }, sid, { gid: GID, v: '5.0' });
  console.log('save ->', JSON.stringify(res).slice(0, 300));
  const after = await api('thing.m.linkage.rule.detail.find', { ruleId }, sid, { gid: GID });
  const acts = (after.actions || []).map(a => `${a.actionExecutor} -> ${a.entityId} (${(a.extraProperty || {}).keyName})`);
  console.log('acoes depois do save:', acts.join(' ; ') || '(nenhuma)');
})();
