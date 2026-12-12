const { getSession, api } = require('./lib/positivo-client');
(async () => {
  const sid = await getSession({ quiet: true });
  const gid = 34967370;
  const list = await api('thing.m.linkage.rule.simple.query', {}, sid, { gid });
  const rules = Array.isArray(list) ? list : (list.rules || list.data || []);
  console.log('regras:', rules.length);
  for (const r of rules) {
    const ruleId = r.ruleId || r.id;
    const d = await api('thing.m.linkage.rule.detail.find', { ruleId }, sid, { gid });
    const acts = (d.actions || []).map(a => {
      const k = a.extraProperty || {};
      return (a.actionExecutor || '') + ':' + (a.entityName || a.entityId || '') + '/' + (k.keyName || '');
    });
    const hit = acts.some(a => /livia/i.test(a) || /desligar/i.test(a) || /power off/i.test(a));
    if (hit) {
      console.log('---', JSON.stringify(d.name), '|', ruleId, '| acoes:', acts.join(' ; '), '| condicoes:', JSON.stringify(d.conditions || []).slice(0, 300));
    }
  }
  console.log('varredura concluida');
})();
