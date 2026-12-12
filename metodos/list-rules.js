const { getSession, api } = require('./lib/positivo-client');
(async () => {
  const sid = await getSession({ quiet: true });
  const locs = await api('tuya.m.location.list', {}, sid);
  for (const loc of locs) {
    const gid = loc.groupId;
    const rules = await api('thing.m.linkage.rule.simple.query', null, sid, { gid }).catch(e => 'ERRO ' + e.message);
    if (!Array.isArray(rules)) { console.log(loc.name, 'gid', gid, '->', rules); continue; }
    console.log(`\n== ${loc.name} (gid ${gid}): ${rules.length} regras ==`);
    for (const r of rules) {
      const acts = (r.actions || []).map(a => `${a.actionExecutor} -> ${a.entityId}`).join(' ; ');
      console.log(`- [${r.ruleId || r.id}] "${r.name}" enabled=${r.enabled} type=${r.ruleType} | ${acts}`);
    }
  }
})();
