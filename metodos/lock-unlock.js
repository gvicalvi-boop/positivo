// Destranca a Smart Fechadura via API Positivo/Tuya.
// Uso: node metodos/lock-unlock.js [--enable] [--status] [--timeout SEG]
//   --enable  Liga UNLOCK_PHONE_REMOTE (só precisa uma vez)
//   --status  Só mostra o status da fechadura e sai
//   --timeout Tempo máximo esperando o pedido no teclado (default 240s)

require('dotenv').config();
const { getSession } = require('../lib/positivo-client');
const lock = require('../lib/lock');

const args = process.argv.slice(2);
const timeoutIdx = args.indexOf('--timeout');
const timeoutMs = timeoutIdx >= 0 ? Number(args[timeoutIdx + 1]) * 1000 : 240000;

(async () => {
  const sid = await getSession({ quiet: true });

  if (args.includes('--enable')) {
    const ok = await lock.enableRemoteUnlock(sid);
    console.log(`UNLOCK_PHONE_REMOTE: ${ok ? 'ligado' : 'FALHOU — verifique'}`);
    if (!ok) process.exit(1);
  }

  if (args.includes('--status')) {
    const s = await lock.getLockStatus(sid);
    console.log(`Porta: ${s.door} | Bateria: ${s.battery}${s.batteryPct != null ? ` (${s.batteryPct}%)` : ''} | Alarme: ${s.alarm || '-'} | Pedido: ${s.unlockRequest}`);
    return;
  }

  console.log('Acione o pedido de abertura remota no teclado da fechadura...');
  const r = await lock.unlockViaRequest(sid, lock.LOCK_DEVICE_ID, timeoutMs);
  if (r.opened) {
    console.log('🎉 Fechadura DESTRANCADA!');
  } else if (r.countdown) {
    console.log('Comando aceito pela nuvem, mas a porta não reportou "open". Verifique fisicamente.');
  } else {
    console.log('Timeout — nenhum pedido de abertura foi acionado no teclado.');
    process.exit(1);
  }
})().catch((e) => {
  console.error('ERRO:', e.message);
  process.exit(1);
});
