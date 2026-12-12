// Reconstrói a cena "sempre gelado" com as 3 ações IR vistas no print do app:
// Mais frio (mf) -> desumidificar -> poderoso. Sem atraso e sem notificação
// (o servidor não tinha nenhuma ação nela, e o print também não mostra).
const fs = require('fs');
const { getSession, api } = require('./lib/positivo-client');
const NEW_DEVID = 'eb3bb7365141d1acc31wqv';
const NEW_REMOTE_ID = 1797047874;
const GW = '05004868483fda7192be';
const GID = 34967370;
const RULE_ID = 'prq0PQpah3qAI6FE';
function norm(s) { return (s || '').trim().toLowerCase().replace(/\s+/g, ' '); }
(async () => {
  const sid = await getSession({ quiet: true });
  const keys = JSON.parse(fs.readFileSync('/tmp/fujitsu-novo-keys.json', 'utf8'));
  const keysByNorm = {};
  for (const [n, v] of Object.entries(keys)) keysByNorm[norm(n)] = v;
  const src = JSON.parse(fs.readFileSync('/home/hatch/workspace/positivo/fujitsu-quarto-botoes-sensor-off.json', 'utf8'));
  const pulseByNorm = new Map(src.botoes.map(b => [norm(b.nome), b]));
  const detail = await api('thing.m.linkage.rule.detail.find', { ruleId: RULE_ID }, sid, { gid: GID });
  console.log(`cena "${detail.name}" | acoes atuais:`, (detail.actions || []).length);
  const plan = [
    { order: 1, btn: 'mf', show: 'mf' },
    { order: 2, btn: 'desumidificar', show: 'desumidificar' },
    { order: 3, btn: 'poderoso', show: 'poderoso' },
  ];
  const irActions = plan.map(({ order, btn, show }) => {
    const key = keysByNorm[norm(btn)];
    const b = pulseByNorm.get(norm(btn));
    if (!key || !b) throw new Error('botao nao achado: ' + btn);
    return {
      actionDisplayNew: { [String(key.keyId)]: [show, ''] },
      actionExecutor: 'irIssueVii', actionStrategy: 'repeat',
      attribute: 0, devDelMark: false, enabled: true,
      entityId: NEW_DEVID, entityName: 'fujitsu quarto',
      executorProperty: { '1': 'study_key', '3': '', '7': b.dps['7'], '10': 300, '13': 3 },
      executorPropertyKeyOrder: ['1', '13', '3', '7', '10'],
      extraProperty: { devTypeId: '999', gwId: GW, keyId: String(key.keyId), keyName: btn.trim(), remoteId: NEW_REMOTE_ID, vender: '3' },
      offGwSync: false, orderNum: order, pid: 'X54enXVZyZCvH0Ar', ruleId: RULE_ID, status: true,
    };
  });
  const payload = { ...detail, actions: [...(detail.actions || []), ...irActions].sort((a, b) => (a.orderNum || 0) - (b.orderNum || 0)) };
  await api('thing.m.linkage.rule.save', { ruleExpr: payload }, sid, { gid: GID, v: '5.0' });
  const after = await api('thing.m.linkage.rule.detail.find', { ruleId: RULE_ID }, sid, { gid: GID });
  console.log('acoes depois:', after.actions.map(a => `${a.orderNum}:${a.actionExecutor}${a.entityId === NEW_DEVID ? '->fujitsu quarto (' + ((a.extraProperty || {}).keyName || '?') + ')' : ''}`).join(' | '));
})();
