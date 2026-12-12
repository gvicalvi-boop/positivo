// Reconstrói a cena "ar frio luisa" com as 4 ações IR vistas no print do app:
// Auto 18 -> censor a Off -> atraso 4min30s -> auto 22 -> Set ("Definir") -> notificação.
// O atraso e a notificação sobreviveram no servidor; as 4 IR foram apagadas.
const fs = require('fs');
const { getSession, api } = require('./lib/positivo-client');
const NEW_DEVID = 'eb3bb7365141d1acc31wqv';
const NEW_REMOTE_ID = 1797047874;
const GW = '05004868483fda7192be';
const GID = 34967370;
const RULE_ID = '5Whj3YtdVcUAta40';
function norm(s) { return (s || '').trim().toLowerCase().replace(/\s+/g, ' '); }
(async () => {
  const sid = await getSession({ quiet: true });
  const keys = JSON.parse(fs.readFileSync('/tmp/fujitsu-novo-keys.json', 'utf8'));
  const keysByNorm = {};
  for (const [n, v] of Object.entries(keys)) keysByNorm[norm(n)] = v;
  const src = JSON.parse(fs.readFileSync('/home/hatch/workspace/positivo/fujitsu-quarto-botoes-sensor-off.json', 'utf8'));
  const pulseByNorm = new Map(src.botoes.map(b => [norm(b.nome), b]));
  const detail = await api('thing.m.linkage.rule.detail.find', { ruleId: RULE_ID }, sid, { gid: GID });
  console.log(`cena "${detail.name}" | acoes atuais:`, (detail.actions || []).map(a => `${a.actionExecutor}#${a.orderNum}`).join(', '));
  const plan = [
    { order: 1, btn: 'Auto 18', show: 'Auto 18' },
    { order: 2, btn: 'censor a  Off', show: 'censor a Off' },
    { order: 4, btn: 'auto 22', show: 'auto 22' },
    { order: 5, btn: 'Set', show: 'Set' },
  ];
  const irActions = plan.map(({ order, btn, show }) => {
    const key = keysByNorm[norm(btn)];
    const b = pulseByNorm.get(norm(btn));
    if (!key || !b) throw new Error('botao nao achado: ' + btn);
    return {
      actionDisplayNew: { [String(key.keyId)]: [show, ''] },
      actionExecutor: 'irIssueVii',
      actionStrategy: 'repeat',
      attribute: 0, devDelMark: false, enabled: true,
      entityId: NEW_DEVID, entityName: 'fujitsu quarto',
      executorProperty: { '1': 'study_key', '3': '', '7': b.dps['7'], '10': 300, '13': 3 },
      executorPropertyKeyOrder: ['1', '13', '3', '7', '10'],
      extraProperty: { devTypeId: '999', gwId: GW, keyId: String(key.keyId), keyName: btn.trim(), remoteId: NEW_REMOTE_ID, vender: '3' },
      offGwSync: false, orderNum: order, pid: 'X54enXVZyZCvH0Ar', ruleId: RULE_ID, status: true,
    };
  });
  const all = [...(detail.actions || []), ...irActions].sort((a, b) => (a.orderNum || 0) - (b.orderNum || 0));
  const payload = { ...detail, actions: all };
  await api('thing.m.linkage.rule.save', { ruleExpr: payload }, sid, { gid: GID, v: '5.0' });
  const after = await api('thing.m.linkage.rule.detail.find', { ruleId: RULE_ID }, sid, { gid: GID });
  console.log('acoes depois:', after.actions.map(a => `${a.orderNum}:${a.actionExecutor}${a.entityId === NEW_DEVID ? '->fujitsu quarto (' + ((a.extraProperty || {}).keyName || '?') + ')' : ''}`).join(' | '));
})();
