const { getSession, api } = require('./lib/positivo-client');
(async () => {
  const sid = await getSession({ quiet: true });
  const gid = 34967370;
  const d = await api('thing.m.linkage.rule.detail.find', { ruleId: 'zK3YB7U2UV21ShGW' }, sid, { gid });
  console.log('regra:', JSON.stringify(d.name));
  console.log('deviceIds:', JSON.stringify(d.deviceIds));
  for (const a of (d.actions || [])) {
    const k = a.extraProperty || {};
    console.log(`#${a.orderNum} ${a.actionExecutor} -> ${a.entityName || a.entityId} | keyName=${JSON.stringify(k.keyName)} keyId=${k.keyId} | dps7=${(a.executorProperty && a.executorProperty['7'] || '').slice(0, 20)}`);
  }
})();
