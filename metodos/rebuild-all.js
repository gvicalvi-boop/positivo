// Reconstrói as ações IR de todas as cenas do quarto que perderam a ação
// quando o remoto antigo foi excluído. Mapeamento por nome (decodificado
// dos quadros IR: aq=auto+ventilador alto, F=frio+auto, Q=quente+auto).
const fs = require('fs');
const { getSession, api } = require('./lib/positivo-client');
const NEW_DEVID = 'eb3bb7365141d1acc31wqv';
const NEW_REMOTE_ID = 1797047874;
const GW = '05004868483fda7192be';
const GID = 34967370;
function norm(s) { return (s || '').trim().toLowerCase(); }
function mapButton(name) {
  const n = norm(name);
  let m = n.match(/^alto (\d+)$/); if (m) return 'aq' + m[1];
  m = n.match(/^frio (\d+)$/); if (m) return 'F' + m[1];
  m = n.match(/^quente (\d+)$/); if (m) return 'Q' + m[1];
  if (n === 'sleep') return 'sleep';
  if (n === 'ventilar') return 'Ventilar';
  if (n === 'aleta') return 'ajuste aleta';
  if (n === 'poderoso') return 'poderoso';
  if (n === 'desumidificar') return 'desumidificar';
  return null;
}
(async () => {
  const sid = await getSession({ quiet: true });
  const keys = JSON.parse(fs.readFileSync('/tmp/fujitsu-novo-keys.json', 'utf8'));
  const src = JSON.parse(fs.readFileSync('/home/hatch/workspace/positivo/fujitsu-quarto-botoes-sensor-off.json', 'utf8'));
  const pulseByName = new Map(src.botoes.map(b => [norm(b.nome), b]));
  const rules = await api('thing.m.linkage.rule.simple.query', null, sid, { gid: GID });
  let ok = 0, skip = 0, fail = 0;
  for (const r of rules) {
    const btnName = mapButton(r.name);
    if (!btnName) continue;
    const ruleId = r.ruleId || r.id;
    const hasNew = (r.actions || []).some(a => a.entityId === NEW_DEVID);
    if (hasNew) { console.log(`pula "${r.name}" (ja tem acao no remoto novo)`); skip++; continue; }
    const key = keys[norm(btnName)];
    const btn = pulseByName.get(norm(btnName));
    if (!key || !btn) { console.log(`FALTA botao ${btnName} para "${r.name}"`); fail++; continue; }
    try {
      const detail = await api('thing.m.linkage.rule.detail.find', { ruleId }, sid, { gid: GID });
      const action = {
        actionDisplayNew: { [String(key.keyId)]: [btnName, ''] },
        actionExecutor: 'irIssueVii',
        actionStrategy: 'repeat',
        attribute: 0,
        devDelMark: false,
        enabled: true,
        entityId: NEW_DEVID,
        entityName: 'fujitsu quarto',
        executorProperty: { '1': 'study_key', '3': '', '7': btn.dps['7'], '10': 300, '13': 3 },
        executorPropertyKeyOrder: ['1', '13', '3', '7', '10'],
        extraProperty: { devTypeId: '999', gwId: GW, keyId: String(key.keyId), keyName: btnName, remoteId: NEW_REMOTE_ID, vender: '3' },
        offGwSync: false,
        orderNum: (detail.actions || []).length + 1,
        pid: 'X54enXVZyZCvH0Ar',
        ruleId,
        status: true,
      };
      const payload = { ...detail, actions: [...(detail.actions || []), action] };
      await api('thing.m.linkage.rule.save', { ruleExpr: payload }, sid, { gid: GID, v: '5.0' });
      console.log(`OK "${r.name}" -> ${btnName}`);
      ok++;
    } catch (e) { console.log(`ERRO "${r.name}": ${e.message}`); fail++; }
  }
  console.log(`\nresumo: ${ok} reconstruidas, ${skip} ja estavam ok, ${fail} falhas`);
})();
