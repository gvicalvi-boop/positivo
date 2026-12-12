// Varre as cenas/automações da CasaGL e verifica o bit do sensor (byte 14 bit 0)
// nos pulsos IR embutidos nas ações para os remotos Fujitsu sala e Fujitsu Livia.
const { getSession, api } = require('./lib/positivo-client');
const SALA = 'eba7a286731d0b11f5zkop';
const LIVIA = 'eb249f7e191d9ac164lcuz';
function sensorOf(b64) {
  try {
    const buf = Buffer.from(b64, 'base64');
    const dur = [];
    for (let i = 0; i + 1 < buf.length; i += 2) dur.push(buf.readUInt16LE(i));
    const bits = [];
    for (let i = 2; i + 1 < dur.length; i += 2) bits.push(dur[i + 1] > 700 ? 1 : 0);
    if (bits.length < 128) return 'curto';
    let byte14 = 0;
    for (let j = 0; j < 8; j++) byte14 |= bits[14 * 8 + j] << j;
    return (byte14 & 1) ? 'ON' : 'OFF';
  } catch (e) { return 'erro'; }
}
(async () => {
  const sid = await getSession({ quiet: true });
  const gid = 34967370;
  const list = await api('thing.m.linkage.rule.simple.query', {}, sid, { gid });
  const rules = Array.isArray(list) ? list : (list.rules || list.data || []);
  let total = 0, on = [];
  for (const r of rules) {
    const ruleId = r.ruleId || r.id;
    const d = await api('thing.m.linkage.rule.detail.find', { ruleId }, sid, { gid });
    for (const a of (d.actions || [])) {
      if (a.actionExecutor !== 'irIssueVii') continue;
      if (a.entityId !== SALA && a.entityId !== LIVIA) continue;
      const pulse = (a.executorProperty || {})['7'];
      if (!pulse) continue;
      total++;
      const s = sensorOf(pulse);
      const k = (a.extraProperty || {}).keyName || '?';
      if (s === 'ON') on.push(`${d.name} -> ${a.entityName} / ${k}`);
    }
  }
  console.log(`acoes IR sala/livia verificadas: ${total}`);
  console.log(`com sensor ON embutido: ${on.length}`);
  on.forEach(x => console.log(' ON:', x));
})();
