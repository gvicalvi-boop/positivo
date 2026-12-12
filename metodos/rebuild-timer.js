// Reconstrói a automação "tímer ar condicionado" (05:30 todos os dias):
// fujitsu quarto -> Desligar (quebrada no print, remoto antigo apagado)
// Fujitsu Livia -> Desligar (sobreviveu no servidor).
// O print é da tela Automações, e essa é a única automação com Desligar da Livia.
const fs = require('fs');
const { getSession, api } = require('./lib/positivo-client');
const NEW_DEVID = 'eb3bb7365141d1acc31wqv';
const NEW_REMOTE_ID = 1797047874;
const GW = '05004868483fda7192be';
const GID = 34967370;
const RULE_ID = '2OBkjFT5AbZ7gsRA';
function norm(s) { return (s || '').trim().toLowerCase().replace(/\s+/g, ' '); }
(async () => {
  const sid = await getSession({ quiet: true });
  const keys = JSON.parse(fs.readFileSync('/tmp/fujitsu-novo-keys.json', 'utf8'));
  const keysByNorm = {};
  for (const [n, v] of Object.entries(keys)) keysByNorm[norm(n)] = v;
  const src = JSON.parse(fs.readFileSync('/home/hatch/workspace/positivo/fujitsu-quarto-botoes-sensor-off.json', 'utf8'));
  const pulseByNorm = new Map(src.botoes.map(b => [norm(b.nome), b]));
  const detail = await api('thing.m.linkage.rule.detail.find', { ruleId: RULE_ID }, sid, { gid: GID });
  console.log(`regra "${detail.name}" | acoes atuais:`, (detail.actions || []).map(a => `${a.actionExecutor}#${a.orderNum}:${(a.extraProperty || {}).keyName || ''}`).join(', '));
  const livia = (detail.actions || []).find(a => /livia/i.test(a.entityName || ''));
  const liviaOrder = livia ? livia.orderNum : 2;
  const key = keysByNorm[norm('Desligar')];
  const b = pulseByNorm.get(norm('Desligar'));
  if (!key || !b) throw new Error('botao Desligar nao achado');
  const ir = {
    actionDisplayNew: { [String(key.keyId)]: ['Desligar', ''] },
    actionExecutor: 'irIssueVii', actionStrategy: 'repeat',
    attribute: 0, devDelMark: false, enabled: true,
    entityId: NEW_DEVID, entityName: 'fujitsu quarto',
    executorProperty: { '1': 'study_key', '3': '', '7': b.dps['7'], '10': 300, '13': 3 },
    executorPropertyKeyOrder: ['1', '13', '3', '7', '10'],
    extraProperty: { devTypeId: '999', gwId: GW, keyId: String(key.keyId), keyName: 'Desligar', remoteId: NEW_REMOTE_ID, vender: '3' },
    offGwSync: false, orderNum: liviaOrder - 1, pid: 'X54enXVZyZCvH0Ar', ruleId: RULE_ID, status: true,
  };
  const all = [...(detail.actions || []), ir].sort((a, b2) => (a.orderNum || 0) - (b2.orderNum || 0));
  const payload = { ...detail, actions: all };
  await api('thing.m.linkage.rule.save', { ruleExpr: payload }, sid, { gid: GID, v: '5.0' });
  const after = await api('thing.m.linkage.rule.detail.find', { ruleId: RULE_ID }, sid, { gid: GID });
  console.log('acoes depois:', after.actions.map(a => `${a.orderNum}:${a.actionExecutor}->${a.entityName || a.entityId} (${(a.extraProperty || {}).keyName || ''})`).join(' | '));
})();
