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

async function getLockStatus(sid, deviceId = LOCK_DEVICE_ID) {
  const s = await getDeviceStatus(sid, deviceId);
  return {
    door: s[DP_DOOR_STATE],
    battery: s['11'],
    batteryPct: Number(s['12']) || 0,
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
  enableRemoteUnlock,
  confirmRemoteUnlock,
  waitForUnlockRequest,
  unlockViaRequest,
  getLockStatus,
};
