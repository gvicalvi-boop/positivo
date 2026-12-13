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

// Detalhe completo da cena (actions, condicoes, matchType) pra exibir/editar.
async function getSceneDetail(sid, gid, ruleId) {
  return api('thing.m.linkage.rule.detail.find', { ruleId }, sid, { gid });
}

// Liga/desliga uma regra (v1.0 — so o ruleId).
async function setSceneEnabled(sid, ruleId, enabled) {
  const action = enabled ? 'thing.m.linkage.rule.enable' : 'thing.m.linkage.rule.disable';
  return api(action, { ruleId }, sid);
}

// Editavel: aplica patch (name, stickyOnTop, matchType, actions...) no bean
// lido via detail.find e grava com rule.save v5.0.
async function updateScene(sid, gid, ruleId, patch) {
  const bean = await getSceneDetail(sid, gid, ruleId);
  Object.assign(bean, patch);
  return api('thing.m.linkage.rule.save', { ruleExpr: bean }, sid, { gid });
}

async function deleteScene(sid, ruleId) {
  return api('thing.m.linkage.rule.remove', { ruleId }, sid);
}

// Acoes: remover pelo indice e reordenar orderNum sequencial.
async function removeSceneAction(sid, gid, ruleId, index) {
  const bean = await getSceneDetail(sid, gid, ruleId);
  if (index < 0 || index >= bean.actions.length) throw new Error(`índice ${index} inválido (0-${bean.actions.length - 1})`);
  const removed = bean.actions.splice(index, 1)[0];
  bean.actions.forEach((a, i) => { a.orderNum = i + 1; });
  await api('thing.m.linkage.rule.save', { ruleExpr: bean }, sid, { gid });
  return removed;
}

// Adiciona acao ao fim. Tipos:
//   delay {seconds, minutes}
//   push (notificacao)
//   clone {fromRuleId, actionIndex} — copia acao de outra cena (IR, dpIssue etc.)
async function addSceneAction(sid, gid, ruleId, spec) {
  const bean = await getSceneDetail(sid, gid, ruleId);
  let action;
  if (spec.type === 'clone') {
    const src = await getSceneDetail(sid, gid, spec.fromRuleId);
    const tpl = src.actions[spec.actionIndex];
    if (!tpl) throw new Error(`ação ${spec.actionIndex} não existe na cena origem`);
    action = JSON.parse(JSON.stringify(tpl));
    delete action.id; delete action.gmtModified; delete action.i18nTime;
    action.ruleId = ruleId;
  } else if (spec.type === 'delay') {
    action = {
      actionExecutor: 'delay', actionStrategy: 'edge', enabled: true, status: true,
      entityId: 'delay',
      executorProperty: { minutes: String(spec.minutes || 0), seconds: String(spec.seconds || 0) },
      executorPropertyKeyOrder: ['seconds', 'minutes'],
    };
  } else if (spec.type === 'push') {
    action = { actionExecutor: 'appPushTrigger', actionStrategy: 'edge', enabled: true, status: true, entityId: '' };
  } else {
    throw new Error(`tipo desconhecido: ${spec.type} (delay, push, clone)`);
  }
  action.orderNum = bean.actions.length + 1;
  bean.actions.push(action);
  await api('thing.m.linkage.rule.save', { ruleExpr: bean }, sid, { gid });
  return action;
}

// Resumo legivel de uma action (IR, DP de device, push, delay...).
function summarizeAction(a) {
  const who = (a.entityName || '').trim() || a.entityId || 'app';
  const exec = a.actionExecutor;
  if (exec === 'irIssueVii' || exec === 'irIssue') {
    const key = a.extraProperty?.keyName || a.extraProperty?.key ||
      Object.values(a.actionDisplayNew || {})[0]?.[0] || '';
    return `${who} → IR "${key}"`;
  }
  if (exec === 'dpIssue') {
    const dps = Object.keys(a.actionDisplayNew || {}).join(', ');
    return `${who} → ${dps || 'DP'}`;
  }
  if (exec === 'ruleTrigger') {
    return `roda cena "${who}"`;
  }
  if (exec === 'appPushTrigger') return 'notificação push';
  if (exec === 'deviceGroupDpIssue') return `grupo ${who}`;
  if (exec === 'delay') {
    const m = Number(a.executorProperty?.minutes || 0), s = Number(a.executorProperty?.seconds || 0);
    return `aguardar ${m}m${s}s`;
  }
  return `${exec} (${who})`;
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

module.exports = {
  listScenes,
  triggerScene,
  runSceneByName,
  getSceneDetail,
  setSceneEnabled,
  updateScene,
  deleteScene,
  removeSceneAction,
  addSceneAction,
  summarizeAction,
};
