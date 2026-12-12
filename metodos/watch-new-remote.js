// Monitora o gateway do quarto esperando um remoto novo (ex.: "teste copia").
// Uso: node watch-new-remote.js [minutos] [nome-esperado]
// Sai 0 com o nome do remoto novo quando aparece, ou 1 ao expirar o tempo.
const { getSession, listDevices, listAllRemotes } = require('./lib/positivo-client');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const minutes = parseInt(process.argv[2] || '45', 10);
  const expected = (process.argv[3] || 'teste copia').toLowerCase();
  const sid = await getSession({ quiet: true });
  const baseline = new Set();
  const snap = async () => {
    const devices = await listDevices(sid, { quiet: true, forceRefresh: true });
    const all = await listAllRemotes(sid, devices);
    const quarto = all.find(g => (g.gateway.name || '').toLowerCase().includes('quarto'));
    return (quarto ? quarto.remotes : []).map(r => r.name);
  };
  const first = await snap();
  first.forEach(n => baseline.add(n.trim().toLowerCase()));
  console.log('baseline quarto (' + first.length + '): ' + first.join(' | '));
  const deadline = Date.now() + minutes * 60 * 1000;
  while (Date.now() < deadline) {
    await sleep(60000);
    try {
      const now = await snap();
      const fresh = now.filter(n => !baseline.has(n.trim().toLowerCase()));
      if (fresh.length) {
        console.log('NOVO REMOTO: ' + fresh.join(' | ') + ' | todos agora: ' + now.join(' | '));
        process.exit(0);
      }
      if (now.some(n => n.trim().toLowerCase().includes(expected))) {
        console.log('REMOTO ESPERADO ENCONTRADO: ' + expected);
        process.exit(0);
      }
    } catch (e) { console.log('tentativa falhou, continuo:', e.message); }
  }
  console.log('TEMPO ESGOTADO: nenhum remoto novo em ' + minutes + ' min');
  process.exit(1);
})();
