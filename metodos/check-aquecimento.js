const { getSession, api } = require('./lib/positivo-client');
(async () => {
  const sid = await getSession({ quiet: true });
  const gid = 34967370;
  const d = await api('thing.m.linkage.rule.detail.find', { ruleId: '064il8cAiagMalkt' }, sid, { gid });
  console.log('regra:', JSON.stringify(d.name));
  console.log('deviceIds:', JSON.stringify(d.deviceIds));
  console.log('condicoes:', JSON.stringify(d.conditions || []).slice(0, 400));
  for (const a of (d.actions || [])) {
    const k = a.extraProperty || {};
    console.log(`#${a.orderNum} ${a.actionExecutor} -> ${a.entityName || a.entityId} | keyName=${JSON.stringify(k.keyName)} keyId=${k.keyId} | entityId=${a.entityId}`);
  }
})();
