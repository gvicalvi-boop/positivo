// Smart Fechadura Wi-Fi de Embutir — controle via API Positivo/Tuya.
// Descoberto por engenharia reversa do APK "Positivo Casa Inteligente" (SmartLockBasicTuya.java).
//
// Unlock remoto: a fechadura só aceita destrancar quando existe um pedido
// pendente (alguém aciona "abertura remota" no teclado -> DP9 começa a contar).
// Aí chamamos tuya.m.device.lock.remote.unlock v2.0 com {open:false, confirm:true}.
//
// Pré-requisito (uma vez só): prop UNLOCK_PHONE_REMOTE=true — feito por enableRemoteUnlock().

const { api, getDeviceStatus } = require('./positivo-client');

const LOCK_DEVICE_ID = process.env.LOCK_DEVICE_ID || 'eb00cba4a6d5ce52b1nciz';
const UNLOCK_API = 'tuya.m.device.lock.remote.unlock';
const DP_UNLOCK_REQUEST = '9'; // countdown do pedido de abertura remota
const DP_DOOR_STATE = '18'; // closed/open/unknown
const DP_UNLOCK_RESULT = '50'; // AAAB=sucesso, AwAB=falha/timeout

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Liga o switch "abertura remota" do aparelho (prop UNLOCK_PHONE_REMOTE).
// Sem isso a API até aceita o unlock, mas a fechadura rejeita (3 bips).
async function enableRemoteUnlock(sid, deviceId = LOCK_DEVICE_ID) {
  await api(
    'thing.m.device.props.save',
    { devId: deviceId, propKvs: JSON.stringify({ UNLOCK_PHONE_REMOTE: 'true' }) },
    sid,
    { v: '1.0' }
  );
  const props = await api(
    'thing.m.device.props.fetch',
    { devId: deviceId, props: 'UNLOCK_PHONE_REMOTE' },
    sid,
    { v: '1.0' }
  );
  return props?.UNLOCK_PHONE_REMOTE === 'true';
}

// Confirma um pedido de abertura pendente (o que o app faz ao tocar em "abrir"
// na notificação do pedido). Só funciona com DP9 > 0.
async function confirmRemoteUnlock(sid, deviceId = LOCK_DEVICE_ID) {
  return api(
    UNLOCK_API,
    { devId: deviceId, open: false, confirm: true },
    sid,
    { v: '2.0' }
  );
}

// Espera um pedido de abertura no teclado (DP9 > 0). Retorna o countdown.
async function waitForUnlockRequest(sid, deviceId = LOCK_DEVICE_ID, timeoutMs = 240000, pollMs = 1000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const status = await getDeviceStatus(sid, deviceId);
    const countdown = Number(status[DP_UNLOCK_REQUEST]);
    if (countdown > 0) return countdown;
    await sleep(pollMs);
  }
  return 0;
}

// Fluxo completo: espera o pedido no teclado e destranca.
// Retorna { opened, countdown } — confirma observando a DP18 ir para "open".
async function unlockViaRequest(sid, deviceId = LOCK_DEVICE_ID, timeoutMs = 240000) {
  const countdown = await waitForUnlockRequest(sid, deviceId, timeoutMs);
  if (!countdown) return { opened: false, countdown: 0 };

  await confirmRemoteUnlock(sid, deviceId);

  for (let i = 0; i < 10; i++) {
    await sleep(1500);
    const status = await getDeviceStatus(sid, deviceId);
    if (status[DP_DOOR_STATE] === 'open') return { opened: true, countdown };
  }
  return { opened: false, countdown };
}

// ── Membros ────────────────────────────────────
// thing.m.device.member.list v2.0 — dpIds = DPs de unlock mode a expandir
// (1=digital, 2=senha, 3=temp, 5=cartao, 7=chave; unlockCountMap conta por dpId).
const LOCK_DP_IDS = '1,2,3,5,7';

async function listMembers(sid, deviceId = LOCK_DEVICE_ID) {
  const list = await api(
    'thing.m.device.member.list',
    { devId: deviceId, dpIds: LOCK_DP_IDS },
    sid,
    { v: '2.0' }
  );
  const members = (list || []).map((m) => ({
    userId: m.userId,
    lockUserId: m.lockUserId,
    name: (m.nickName || '').trim(),
    contact: m.userContact,
    userType: m.userType,
    local: false,
    unlockCountMap: m.unlockCountMap || {},
    unlockList: (m.unlockList || []).map((u) => (typeof u === 'string' ? u : u.unlockName || u)),
  }));

  // member.list so traz usuarios com conta no app. Usuarios cadastrados
  // direto na fechadura (ex.: digital enrolada no teclado) aparecem so no
  // panel.list — userType 30 = local, sem conta vinculada.
  let panel = [];
  try {
    panel = await api('thing.m.device.member.panel.list', { devId: deviceId }, sid, { v: '1.0' });
  } catch { /* fechadura pode nao expor */ }
  const known = new Set(members.map((m) => String(m.userId)));
  for (const p of panel || []) {
    if (known.has(String(p.userId))) continue;
    // puxa os metodos de destrave desse usuario local
    let unlockList = [];
    try {
      const ul = await api('tuya.m.device.lock.unlock.list', { devId: deviceId, userId: p.userId }, sid, { v: '1.0' });
      unlockList = (ul || []).flatMap((g) => (g.unlockList || []).map((u) => u.unlockName)).filter(Boolean);
    } catch { /* sem metodos visiveis */ }
    members.push({
      userId: p.userId,
      lockUserId: p.lockUserId,
      name: (p.nickName || '').trim(),
      contact: p.userContact || '',
      userType: p.userType,
      local: true,
      unlockCountMap: {},
      unlockList,
    });
  }
  return members;
}

// ── Senhas temporarias (offline passwords) ─────
// Este modelo e BLE: temppwd.create falha (encrypt lado do servidor precisa
// da chave local). O caminho que funciona e o offlinepwd — senha algoritmica
// gerada na nuvem, validada pelo firmware sem conectividade.
//   pwdType 0 = MULTIPLE (validade: janela gmtStart->gmtExpired, uso repetido)
//   pwdType 1 = SINGLE   (uma vez so; servidor fixa janela ~6h)
//   pwdType 9 = CLEAR_ALL (limpa todas — NAO usar aqui)
// status na query: 1 = ativas ("a usar"); 0/2/3 devolvem o histórico de expiradas.
// O campo `pwd` vem vazio na listagem — os dígitos só aparecem na criação.
const PWD_TYPES = { multiple: 0, once: 1 };

async function listTempPasswords(sid, { type = 'multiple', status } = {}, deviceId = LOCK_DEVICE_ID) {
  const pwdType = PWD_TYPES[type];
  if (pwdType === undefined) throw new Error(`type inválido: ${type} (multiple|once)`);
  const list = await api(
    'thing.m.device.lock.offlinepwd.list',
    {
      devId: deviceId,
      pwdType,
      offset: 0,
      limit: 50,
      status: status ?? 1,
    },
    sid,
    { v: '1.0' }
  );
  return (list || []).map((p) => ({
    pwdId: p.pwdId,
    name: p.pwdName,
    type: p.pwdTypeCode,
    gmtStart: Number(p.gmtStart),
    gmtExpired: Number(p.gmtExpired),
    status: p.status,
    hasClearPwd: p.hasClearPwd,
  }));
}

// Gera senha offline. opts: {name, type:'once'|'multiple', start, end (epoch s),
// countryCode, mobile}. Retorna {pwd, pwdId, gmtStart, gmtExpired}.
async function createTempPassword(sid, { name, type = 'once', start, end, countryCode = '55', mobile = '' }, deviceId = LOCK_DEVICE_ID) {
  const pwdType = PWD_TYPES[type];
  if (pwdType === undefined) throw new Error(`type inválido: ${type} (multiple|once)`);
  const r = await api(
    'thing.m.device.lock.offlinepwd.get',
    {
      devId: deviceId,
      gmtStart: start,
      gmtExpired: end,
      pwdType,
      countryCode,
      pwdName: name,
      mobile,
    },
    sid,
    { v: '3.0' }
  );
  return {
    pwd: r.pwd,
    pwdId: r.pwdId,
    gmtStart: Number(r.gmtStart),
    gmtExpired: Number(r.gmtExpired),
    name: r.pwdName,
  };
}

// Revoga senha MULTIPLE: retorna um "clear code" — digitando-o no teclado
// a fechadura limpa a senha offline associada. SINGLE nao revoga (expira/uso).
async function revokeTempPassword(sid, pwdId, deviceId = LOCK_DEVICE_ID) {
  const r = await api(
    'thing.m.device.lock.offlinepwd.revoke',
    { devId: deviceId, pwdId: String(pwdId) },
    sid,
    { v: '1.0' }
  );
  return {
    clearPwd: r.pwd,
    clearPwdId: r.pwdId,
    gmtStart: Number(r.gmtStart),
    gmtExpired: Number(r.gmtExpired),
  };
}

async function getLockStatus(sid, deviceId = LOCK_DEVICE_ID) {
  const s = await getDeviceStatus(sid, deviceId);
  return {
    door: s[DP_DOOR_STATE],
    battery: s['11'],
    batteryPct: Number(s['12']) || null,
    alarm: s['8'],
    unlockRequest: Number(s[DP_UNLOCK_REQUEST]) || 0,
    unlockApp: Number(s['15']) || 0,
    reverseLock: s['13'],
    antiLock: s['21'],
    raw: s,
  };
}

module.exports = {
  LOCK_DEVICE_ID,
  DP_UNLOCK_REQUEST,
  DP_DOOR_STATE,
  DP_UNLOCK_RESULT,
  PWD_TYPES,
  enableRemoteUnlock,
  confirmRemoteUnlock,
  waitForUnlockRequest,
  unlockViaRequest,
  getLockStatus,
  listMembers,
  listTempPasswords,
  createTempPassword,
  revokeTempPassword,
};
