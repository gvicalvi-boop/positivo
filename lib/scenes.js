// Cenas/automações Positivo/Tuya (tap-to-run e regras).
// Listar: tuya.m.location.list -> thing.m.linkage.rule.simple.query (por gid)
// Disparar: thing.m.linkage.rule.trigger { ruleId } + gid na query

const { api, normName } = require('./positivo-client');

// Lista todas as regras de todos os locais da conta.
async function listScenes(sid) {
  const locs = await api('tuya.m.location.list', {}, sid);
  const scenes = [];
  for (const loc of locs) {
    const gid = loc.groupId;
    const rules = await api('thing.m.linkage.rule.simple.query', null, sid, { gid }).catch(() => []);
    for (const r of rules) {
      scenes.push({
        gid,
        ruleId: r.ruleId || r.id,
        name: r.name,
        enabled: r.enabled,
        type: r.ruleType,
        actions: (r.actions || []).length,
        location: loc.name,
      });
    }
  }
  return scenes;
}

async function triggerScene(sid, gid, ruleId) {
  return api('thing.m.linkage.rule.trigger', { ruleId }, sid, { gid });
}

// Dispara uma cena pelo nome (exato, ignorando acento/case; fallback substring).
async function runSceneByName(sid, name) {
  const scenes = await listScenes(sid);
  const wanted = normName(name);
  const norm = (s) =>
    normName(s)
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '');

  const target = norm(name);
  let matches = scenes.filter((s) => norm(s.name) === target);
  if (!matches.length) matches = scenes.filter((s) => norm(s.name).includes(target));
  if (!matches.length) {
    const names = scenes.map((s) => s.name).join(', ');
    throw new Error(`Cena "${name}" não encontrada. Disponíveis: ${names || '(nenhuma)'}`);
  }
  if (matches.length > 1) {
    throw new Error(`Cena "${name}" é ambígua: ${matches.map((m) => m.name).join(', ')}`);
  }
  const scene = matches[0];
  await triggerScene(sid, scene.gid, scene.ruleId);
  return scene;
}

module.exports = { listScenes, triggerScene, runSceneByName };
