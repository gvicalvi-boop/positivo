// Aprende um botão IR físico num remoto DIY da conta.
// Uso: node metodos/learn-button.js "<nome do remoto>" ["nome do botão"] [--timeout SEG]
// Fluxo: ativa study_key no remoto -> espera voce apertar o botao no controle
// físico apontando pro gateway -> mostra a chave capturada.
// Se passar nome do botão, salva via learn.save como chave do remoto.

require('dotenv').config();
const { getSession, api, sendDps, findRemote } = require('../lib/positivo-client');

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const remoteName = args[0];
const buttonName = args[1];
const ti = process.argv.indexOf('--timeout');
const timeoutMs = ti >= 0 ? Number(process.argv[ti + 1]) * 1000 : 120000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!remoteName) {
  console.error('uso: node metodos/learn-button.js "<remoto>" ["botao"] [--timeout SEG]');
  process.exit(1);
}

(async () => {
  const sid = await getSession({ quiet: true });
  const { gateway, remote } = await findRemote(sid, remoteName);
  console.log(`Remoto "${remote.name}" no gateway "${gateway.name}"`);

  const params = { devId: gateway.deviceId, gwId: gateway.deviceId, subDevId: remote.devId, vender: '3' };
  const before = await api('tuya.m.infrared.learn.get', params, sid);
  console.log(`Chaves aprendidas: ${before.length}`);

  await sendDps(sid, remote.devId, gateway.deviceId, { 1: 'study_key' });
  console.log('MODO APRENDIZADO ATIVO — aponte o controle físico e aperte o botão...');

  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const keys = await api('tuya.m.infrared.learn.get', params, sid).catch(() => null);
    if (keys && keys.length > before.length) {
      const nova = keys[keys.length - 1];
      console.log(`\nCAPTURADO! keyId=${nova.keyId}`);
      console.log('compressPulse:', nova.compressPulse);
      if (buttonName) {
        for (const action of ['tuya.m.infrared.learn.save', 'thing.m.infrared.learn.save']) {
          try {
            await api(action, { ...params, keyId: nova.keyId, keyName: buttonName }, sid, { v: '3.0' });
            console.log(`Salvo como "${buttonName}" via ${action}`);
            return;
          } catch (e) { console.log(`${action} falhou:`, e.message.slice(0, 80)); }
        }
        console.log('Capturado mas não salvo — copie o compressPulse acima.');
      }
      return;
    }
    process.stdout.write('.');
    await sleep(1500);
  }
  console.log('\nTimeout — nada capturado. O modo de aprendizado expira sozinho.');
})().catch((e) => {
  console.error('ERRO:', e.message);
  process.exit(1);
});
