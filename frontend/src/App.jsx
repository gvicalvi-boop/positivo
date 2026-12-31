import { useEffect, useState } from 'react';

const API = import.meta.env.VITE_API_URL || '';

async function api(path, options) {
  const res = await fetch(`${API}${path}`, options);
  const json = await res.json().catch(() => null);
  if (!json) throw new Error(`HTTP ${res.status} — resposta não-JSON`);
  if (!json.success && json.ok !== true) throw new Error(json.error || 'Erro na API');
  return json;
}

const yn = (v) => (v == null ? '—' : v ? 'Sim' : 'Não');

function RemotePanel({ title, icon, children, onSend, sending }) {
  return (
    <section className="card remote-card">
      <h2>{icon} {title}</h2>
      {children}
    </section>
  );
}

export default function App() {
  const [catalog, setCatalog] = useState(null);
  const [gateway, setGateway] = useState(null);
  const [allRemotes, setAllRemotes] = useState([]);
  const [tab, setTab] = useState('vacuum');
  const [acMode, setAcMode] = useState(0);
  const [acTemp, setAcTemp] = useState(22);
  const [acFan, setAcFan] = useState(0);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState('');
  const [msg, _setMsg] = useState('');
  const [sayPolite, setSayPolite] = useState('');
  const [sayAssertive, setSayAssertive] = useState('');
  // live regions persistentes: ficam montadas e vazias — texto injetado depois anuncia.
  // clear+set re-anuncia ate mensagem identica. erros/avisos vao pro assertive (interrompe).
  const setMsg = (m) => {
    _setMsg(m);
    if (!m) return;
    const err = m.startsWith('❌') || m.startsWith('Erro') || m.startsWith('⚠️');
    const setter = err ? setSayAssertive : setSayPolite;
    setter('');
    setTimeout(() => setter(m), 150);
  };
  const [lock, setLock] = useState(null);
  const [vac, setVac] = useState(null);
  const [vacSay, setVacSay] = useState('');
  const [vacRooms, setVacRooms] = useState([]);
  const [vacZones, setVacZones] = useState(null);
  const [vacWhere, setVacWhere] = useState(null);
  const [vacRoomSel, setVacRoomSel] = useState('');
  const [mapTs, setMapTs] = useState(0);

  const [lockMembers, setLockMembers] = useState([]);
  const [lockPwds, setLockPwds] = useState([]);
  const [lockAutoApprove, setLockAutoApprove] = useState(null);
  const [pwdForm, setPwdForm] = useState({ name: '', type: 'once', hours: '24' });
  const [thermo, setThermo] = useState(null);
  const [thermoSay, setThermoSay] = useState('');
  const [thermoLoading, setThermoLoading] = useState(false);
  const [tvRemote, setTvRemote] = useState('TV sala');
  const [acRemote, setAcRemote] = useState('Ar Condicionado sala');
  const [irRemote, setIrRemote] = useState('');
  const [irButtons, setIrButtons] = useState([]);
  const [home, setHome] = useState([]);
  const [homeStatus, setHomeStatus] = useState({});
  const [scenes, setScenes] = useState([]);
  const [sceneDetail, setSceneDetail] = useState({});
  const [account, setAccount] = useState(null);

  const loadLockStatus = () => {
    api('/api/lock/status').then(setLock).catch(() => setLock(null));
    api('/api/lock/auto-approve').then(setLockAutoApprove).catch(() => {});
  };

  const loadLockPeople = async () => {
    const [m, pOnce, pMult] = await Promise.all([
      api('/api/lock/members').catch(() => ({ members: [] })),
      api('/api/lock/passwords?type=once').catch(() => ({ passwords: [] })),
      api('/api/lock/passwords?type=multiple').catch(() => ({ passwords: [] })),
    ]);
    const now = Date.now() / 1000;
    const pwds = [...(pOnce.passwords || []), ...(pMult.passwords || [])]
      .filter((p) => p.gmtExpired > now);
    setLockMembers(m.members || []);
    setLockPwds(pwds);
  };

  const loadVacuum = async () => {
    const [st, rm, zn, wh] = await Promise.all([
      api('/api/vacuum/status').catch(() => null),
      api('/api/vacuum/rooms').catch(() => ({ rooms: [] })),
      api('/api/vacuum/zones').catch(() => null),
      api('/api/vacuum/where').catch(() => null),
    ]);
    setVac(st); setVacRooms(rm.rooms || []); setVacZones(zn); setVacWhere(wh);
    const where = wh?.room || (st?.room ? `cômodo ${st.room}` : '');
    const say = st
      ? `Aspirador ${st.statusLabel || `estado ${st.status}`}${where ? `, em ${where}` : ''}`
      : 'Aspirador não respondeu — tente atualizar';
    setVacSay('');
    setTimeout(() => setVacSay(say), 150);
  };

  const vacuumAction = async (action, label) => {
    setSending(`vac-${action}`); setMsg('');
    try {
      await api('/api/vacuum/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
      setMsg(`✅ ${label || action} enviado`);
      loadVacuum();
    } catch (e) { setMsg(`❌ ${e.message}`); }
    finally { setSending(''); }
  };

  const vacuumSet = async (prop, value) => {
    setSending(`vac-${prop}`); setMsg('');
    try {
      await api('/api/vacuum/set', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prop, value }) });
      setMsg(`✅ ${prop}=${value} enviado`);
      loadVacuum();
    } catch (e) { setMsg(`❌ ${e.message}`); }
    finally { setSending(''); }
  };

  useEffect(() => {
    Promise.all([api('/api/commands'), api('/api/remotes')])
      .then(([cat, rem]) => {
        setCatalog(cat);
        setGateway((rem.gateways || []).find((g) => g.online) || (rem.gateways || [])[0] || null);
        setAllRemotes((rem.gateways || []).flatMap((g) => (g.remotes || []).map((r) => r.name.trim())));
      })
      .catch((e) => setMsg(`Erro: ${e.message}`))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (tab === 'lock') { loadLockStatus(); loadLockPeople(); }
    if (tab === 'vacuum') loadVacuum();
    if (tab === 'home' && !home.length) loadHome();
    if (tab === 'scenes' && !scenes.length) loadScenes();
    if (tab === 'account' && !account) loadAccount();
    // leitura BLE leva ate ~1min — so refaz se nao tiver dado ou passou de 10min
    if (tab === 'thermo' && (!thermo || Date.now() - thermo.at > 10 * 60 * 1000)) loadThermo();
  }, [tab]);

  const loadScenes = () =>
    api('/api/scenes').then((r) => setScenes(r.scenes || [])).catch((e) => setMsg(`❌ ${e.message}`));

  const sceneAct = (path, body, ok) => {
    setSending(`scene-${body.ruleId}`);
    api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(() => { setMsg(ok); loadScenes(); })
      .catch((e) => setMsg(`❌ ${e.message}`))
      .finally(() => setSending(''));
  };

  const toggleSceneDetail = (s) => {
    if (sceneDetail[s.ruleId]) { setSceneDetail((d) => ({ ...d, [s.ruleId]: null })); return; }
    loadSceneDetail(s);
  };

  const loadSceneDetail = (s) =>
    api(`/api/scenes/${s.ruleId}/detail?gid=${s.gid}`)
      .then((r) => setSceneDetail((d) => ({ ...d, [s.ruleId]: r.scene })))
      .catch((e) => setMsg(`❌ ${e.message}`));

  const sceneActionDel = (s, index, label) => {
    if (!window.confirm(`Remover a ação "${label}" da cena "${s.name.trim()}"?`)) return;
    api('/api/scenes/action/delete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gid: s.gid, ruleId: s.ruleId, index }),
    })
      .then(() => { setMsg(`🗑 ação removida`); loadSceneDetail(s); })
      .catch((e) => setMsg(`❌ ${e.message}`));
  };

  const sceneActionAdd = (s, spec) => {
    api('/api/scenes/action/add', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gid: s.gid, ruleId: s.ruleId, ...spec }),
    })
      .then(() => { setMsg(`✅ ação adicionada`); loadSceneDetail(s); })
      .catch((e) => setMsg(`❌ ${e.message}`));
  };

  const loadAccount = () =>
    api('/api/account').then(setAccount).catch((e) => setMsg(`❌ ${e.message}`));

  const accountAct = (path, body, ok) => {
    api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(() => { setMsg(ok); loadAccount(); })
      .catch((e) => setMsg(`❌ ${e.message}`));
  };

  const loadIrButtons = (remote) => {
    setIrRemote(remote);
    setIrButtons([]);
    if (!remote) return;
    api(`/api/remotes/${encodeURIComponent(remote)}/buttons`)
      .then((r) => { setIrButtons(r.buttons || []); setMsg(`${remote.trim()}: ${(r.buttons || []).length} botões`); })
      .catch((e) => setMsg(`❌ ${e.message}`));
  };

  const sendIr = (button) => {
    setSending(`ir-${button}`);
    api('/api/ir/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ remote: irRemote, button }),
    })
      .then((r) => setMsg(`✅ ${r.remote} → ${r.button}`))
      .catch((e) => setMsg(`❌ ${e.message}`))
      .finally(() => setSending(''));
  };

  const loadHome = async () => {
    const list = await api('/api/smart-devices').catch(() => ({ devices: [] }));
    setHome(list.devices || []);
    const statuses = {};
    await Promise.all((list.devices || []).map(async (d) => {
      statuses[d.name] = await api(`/api/smart-devices/${encodeURIComponent(d.name)}/status`).catch(() => null);
    }));
    setHomeStatus(statuses);
  };

  const homeCmd = async (name, cmd) => {
    setSending(`home-${name}`);
    try {
      await api('/api/device/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, ...cmd }),
      });
      setMsg(`✅ ${name} ${cmd.on === true ? 'ligado' : cmd.on === false ? 'desligado' : 'atualizado'}`);
      const st = await api(`/api/smart-devices/${encodeURIComponent(name)}/status`).catch(() => null);
      if (st) setHomeStatus((s) => ({ ...s, [name]: st }));
    } catch (e) {
      setMsg(`❌ ${e.message}`);
    } finally {
      setSending('');
    }
  };

  const loadThermo = () => {
    setThermoLoading(true);
    api('/api/thermo')
      .then((r) => {
        setThermo(r.result);
        // limpa e reescreve a live region pra re-anunciar mesmo leitura identica
        const say = `Temperatura ${r.result.temp != null ? r.result.temp.toFixed(1) : '—'} graus, umidade ${r.result.hum != null ? r.result.hum.toFixed(0) : '—'} por cento`;
        setThermoSay('');
        setTimeout(() => setThermoSay(say), 150);
        setMsg(r.stale ? `⚠️ Sensor não respondeu — mostrando última leitura` : '✅ Leitura atualizada');
      })
      .catch((e) => setMsg(`❌ ${e.message}`))
      .finally(() => setThermoLoading(false));
  };

  async function sendTv(command) {
    setSending(`tv-${command}`);
    setMsg('');
    try {
      const res = await api('/api/tv/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command, remote: tvRemote }),
      });
      setMsg(`✅ TV → ${res.button}`);
    } catch (e) {
      setMsg(`❌ ${e.message}`);
    } finally {
      setSending('');
    }
  }

  async function sendAc(action) {
    setSending(`ac-${action}`);
    setMsg('');
    try {
      const body = action === 'set'
        ? { action, mode: acMode, temp: acTemp, fan: acFan, remote: acRemote }
        : { action, remote: acRemote };
      const res = await api('/api/ac/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const label = action === 'set'
        ? `${res.button} (${catalog.ac.modes.find(m => m.value === acMode)?.label} ${acTemp}°C)`
        : res.button;
      setMsg(`✅ Ar → ${label}`);
    } catch (e) {
      setMsg(`❌ ${e.message}`);
    } finally {
      setSending('');
    }
  }

  if (loading) return <div className="app"><p className="loading">Carregando...</p></div>;
  if (!catalog) return <div className="app"><p className="loading">Sem dados</p></div>;

  return (
    <div className="app">
      <header>
        <h1>🏠 Casa Inteligente</h1>
        <p className="sub">Controle IR — TV & Ar Condicionado</p>
        {gateway && (
          <p className="gateway">
            {gateway.name} <span className={gateway.online ? 'on' : 'off'}>{gateway.online ? '● online' : '○ offline'}</span>
          </p>
        )}
      </header>

      <nav className="tabs" aria-label="Seções">
        <button type="button" className={tab === 'vacuum' ? 'active' : ''} aria-pressed={tab === 'vacuum'} onClick={() => setTab('vacuum')}>🤖 Aspirador</button>
        <button type="button" className={tab === 'thermo' ? 'active' : ''} aria-pressed={tab === 'thermo'} onClick={() => setTab('thermo')}>🌡️ Sensor</button>
        <button type="button" className={tab === 'ir' ? 'active' : ''} aria-pressed={tab === 'ir'} onClick={() => setTab('ir')}>🎮 Controles</button>
        <button type="button" className={tab === 'home' ? 'active' : ''} aria-pressed={tab === 'home'} onClick={() => setTab('home')}>💡 Casa</button>
        <button type="button" className={tab === 'lock' ? 'active' : ''} aria-pressed={tab === 'lock'} onClick={() => setTab('lock')}>🔐 Fechadura</button>
        <button type="button" className={tab === 'ac' ? 'active' : ''} aria-pressed={tab === 'ac'} onClick={() => setTab('ac')}>❄️ Ar</button>
        <button type="button" className={tab === 'scenes' ? 'active' : ''} aria-pressed={tab === 'scenes'} onClick={() => setTab('scenes')}>🎬 Cenas</button>
        <button type="button" className={tab === 'account' ? 'active' : ''} aria-pressed={tab === 'account'} onClick={() => setTab('account')}>⚙️ Conta</button>
        <button type="button" className={tab === 'tv' ? 'active' : ''} aria-pressed={tab === 'tv'} onClick={() => setTab('tv')}>📺 TV</button>
      </nav>

      <main>
      {tab === 'tv' && (
        <RemotePanel title="Samsung TV" icon="📺">
          <label className="remote-pick">
            Controle
            <select value={tvRemote} onChange={(e) => setTvRemote(e.target.value)}>
              {(catalog.tv.remotes || [catalog.tv.remote]).map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </label>
          <div className="grid tv-power">
            <button type="button" className="power" disabled={!!sending} onClick={() => sendTv('power')}>
              {sending === 'tv-power' ? '...' : '⏻ Power'}
            </button>
          </div>
          <div className="grid">
            {catalog.tv.commands.filter((c) => c.id !== 'power').map((c) => (
              <button key={c.id} type="button" disabled={!!sending} onClick={() => sendTv(c.id)}>
                <span className="btn-icon">{c.icon}</span>
                <span>{c.label}</span>
              </button>
            ))}
          </div>
          <div className="dpad" role="group" aria-label="Navegação da TV">
            <button type="button" className="dpad-btn" aria-label="Cima" disabled={!!sending} onClick={() => sendTv('nav_up')}>↑</button>
            <div className="dpad-mid">
              <button type="button" className="dpad-btn" aria-label="Esquerda" disabled={!!sending} onClick={() => sendTv('nav_left')}>←</button>
              <button type="button" className="dpad-btn ok" disabled={!!sending} onClick={() => sendTv('ok')}>OK</button>
              <button type="button" className="dpad-btn" aria-label="Direita" disabled={!!sending} onClick={() => sendTv('nav_right')}>→</button>
            </div>
            <button type="button" className="dpad-btn" aria-label="Baixo" disabled={!!sending} onClick={() => sendTv('nav_down')}>↓</button>
          </div>
        </RemotePanel>
      )}

      {tab === 'ac' && (
        <RemotePanel title={`Ar ${catalog.ac.brand}`} icon="❄️">
          <label className="remote-pick">
            Ar de qual cômodo
            <select value={acRemote} onChange={(e) => setAcRemote(e.target.value)}>
              {(catalog.ac.remotes || [catalog.ac.remote]).map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </label>
          <div className="grid ac-power">
            <button type="button" className="on" disabled={!!sending} onClick={() => sendAc('on')}>
              {sending === 'ac-on' ? '...' : '▶ Ligar'}
            </button>
            <button type="button" className="off" disabled={!!sending} onClick={() => sendAc('off')}>
              {sending === 'ac-off' ? '...' : '⏹ Desligar'}
            </button>
          </div>

          <div className="ac-controls">
            <label>
              Modo
              <select value={acMode} onChange={(e) => setAcMode(Number(e.target.value))}>
                {catalog.ac.modes.map((m) => (
                  <option key={m.id} value={m.value}>{m.label}</option>
                ))}
              </select>
            </label>

            {acMode !== 2 && (
              <label>
                Temperatura — {acTemp}°C
                <input
                  type="range"
                  min={catalog.ac.tempMin}
                  max={catalog.ac.tempMax}
                  value={acTemp}
                  onChange={(e) => setAcTemp(Number(e.target.value))}
                />
              </label>
            )}

            <label>
              Ventilador
              <select value={acFan} onChange={(e) => setAcFan(Number(e.target.value))}>
                {catalog.ac.fanSpeeds.map((f) => (
                  <option key={f.id} value={f.id}>{f.label}</option>
                ))}
              </select>
            </label>
          </div>

          <button type="button" className="apply" disabled={!!sending} onClick={() => sendAc('set')}>
            {sending === 'ac-set' ? 'Enviando...' : `Aplicar ${catalog.ac.modes.find(m => m.value === acMode)?.label} ${acMode !== 2 ? acTemp + '°C' : ''}`}
          </button>
        </RemotePanel>
      )}

      {tab === 'lock' && (
        <RemotePanel title="Smart Fechadura" icon="🔐">
          {lock ? (
            <div className="lock-status">
              <p>
                Porta: <strong>{lock.door === 'open' ? '🟢 aberta' : lock.door === 'closed' ? '🔒 fechada' : '❓ desconhecido'}</strong>
                {lock.reverseLock && ' · trinco interno'}
                {lock.antiLock && ' · anti-lock'}
              </p>
              <p>
                Bateria: <strong className={lock.battery === 'low' ? 'warn' : ''}>
                  {{ low: '⚠️ fraca', middle: 'média', high: 'alta' }[lock.battery] || lock.battery}
                  {lock.batteryPct != null && ` (${lock.batteryPct}%)`}
                </strong>
              </p>
              {lock.alarm && <p>Último alarme: <strong className="warn">{
                { wrong_finger: 'digital errada', wrong_password: 'senha errada', wrong_card: 'cartão errado',
                  wrong_face: 'rosto errado', low_battery: 'bateria fraca', pry: 'tentativa de arrombamento',
                  shock: 'impacto detectado', unclosed_time: 'porta aberta há muito tempo', hijack: 'alarme de coação',
                  tongue_bad: 'trinco travado', defense: 'modo defesa' }[lock.alarm] || lock.alarm
              }</strong></p>}
              {lock.unlockRequest > 0 && <p>Pedido de abertura ativo: <strong>{lock.unlockRequest}s</strong></p>}
            </div>
          ) : (
            <p className="loading">Carregando status...</p>
          )}
          <div className="grid">
            <button type="button" disabled={!!sending} onClick={async () => {
              setSending('lock-refresh'); setMsg('');
              try { await loadLockStatus(); setMsg('✅ Status atualizado'); }
              catch (e) { setMsg(`❌ ${e.message}`); }
              finally { setSending(''); }
            }}>
              {sending === 'lock-refresh' ? '...' : '🔄 Atualizar'}
            </button>
            <button type="button" className="power" disabled={!!sending} onClick={async () => {
              setSending('lock-unlock'); setMsg('⏳ Acione o pedido de abertura no teclado da fechadura...');
              try {
                const res = await api('/api/lock/unlock', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ timeout: 240 }),
                });
                setMsg(res.opened ? '✅ Fechadura destrancada!' : '❌ Pedido não detectado ou porta não abriu');
                loadLockStatus();
              } catch (e) {
                setMsg(`❌ ${e.message}`);
              } finally {
                setSending('');
              }
            }}>
              {sending === 'lock-unlock' ? 'Aguardando pedido...' : '🔓 Destrancar'}
            </button>
          </div>
          <p className="hint">Destrancar só funciona quando alguém aciona o pedido de abertura no teclado físico — o botão espera por ele por até 4 min. Para deixar alguém entrar sem campainha, gere uma senha abaixo e envie para a pessoa digitar.</p>

          <fieldset className="vac-field">
            <legend>Aguardar visita</legend>
            {lockAutoApprove?.armed ? (
              <>
                <p>
                  🟢 Auto-abertura armada até{' '}
                  <strong>{new Date(lockAutoApprove.until).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</strong>
                  {' '}— quem acionar a abertura no teclado entra.
                </p>
                <button type="button" className="link" disabled={!!sending} onClick={async () => {
                  setSending('lock-aa'); setMsg('');
                  try {
                    await api('/api/lock/auto-approve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: false }) });
                    setMsg('✅ Auto-abertura desarmada');
                    loadLockStatus();
                  } catch (e) { setMsg(`❌ ${e.message}`); }
                  finally { setSending(''); }
                }}>Desarmar</button>
              </>
            ) : (
              <>
                <p className="hint">Arma por 2h: quando alguém acionar a abertura no teclado da fechadura, aprovamos sozinho — a pessoa entra sem você precisar fazer nada.</p>
                <button type="button" className="power" disabled={!!sending} onClick={async () => {
                  setSending('lock-aa'); setMsg('');
                  try {
                    await api('/api/lock/auto-approve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: true, minutes: 120 }) });
                    setMsg('✅ Auto-abertura armada por 2h — quem tocar a campainha entra');
                    loadLockStatus();
                  } catch (e) { setMsg(`❌ ${e.message}`); }
                  finally { setSending(''); }
                }}>
                  {sending === 'lock-aa' ? '...' : '🔔 Armar auto-abertura (2h)'}
                </button>
              </>
            )}
            {lockAutoApprove?.lastEvent?.action === 'approved' && (
              <p className="hint">Última abertura aprovada: {new Date(lockAutoApprove.lastEvent.at).toLocaleString('pt-BR')}</p>
            )}
          </fieldset>

          <fieldset className="vac-field">
            <legend>Membros ({lockMembers.length})</legend>
            <ul className="vac-rooms">
              {lockMembers.map((m) => (
                <li key={m.userId}>
                  <strong>{m.name}</strong>{m.local ? ' (cadastrado na fechadura)' : ''}
                  {m.unlockList.length ? ` — ${m.unlockList.join(', ')}` : ' — sem métodos cadastrados'}
                </li>
              ))}
              {!lockMembers.length && <li>Nenhum membro encontrado</li>}
            </ul>
          </fieldset>

          <fieldset className="vac-field">
            <legend>Senhas para visitantes</legend>
            <ul className="vac-rooms">
              {lockPwds.map((p) => (
                <li key={p.pwdId}>
                  <strong>{p.name}</strong>
                  {` — ${p.type === 'once' ? 'uso único' : 'reutilizável'}`}
                  {' — '}{new Date(p.gmtStart * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                  {' até '}{new Date(p.gmtExpired * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                  {p.type !== 'once' && <button type="button" className="link" disabled={!!sending} onClick={async () => {
                    setSending(`pwd-rev-${p.pwdId}`); setMsg('');
                    try {
                      const r = await api('/api/lock/passwords/revoke', {
                        method: 'POST', headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ pwdId: p.pwdId }),
                      });
                      setMsg(`✅ Clear code gerado: ${r.clearPwd} — digite no teclado para apagar a senha`);
                      loadLockPeople();
                    } catch (e) { setMsg(`❌ ${e.message}`); }
                    finally { setSending(''); }
                  }}>revogar</button>}
                </li>
              ))}
              {!lockPwds.length && <li>Nenhuma senha com validade ativa</li>}
            </ul>

            <form className="pwd-form" onSubmit={async (e) => {
              e.preventDefault();
              setSending('pwd-create'); setMsg('');
              try {
                const now = Math.floor(Date.now() / 1000);
                const hours = Math.max(1, Number(pwdForm.hours) || 24);
                const r = await api('/api/lock/passwords', {
                  method: 'POST', headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    name: pwdForm.name.trim(),
                    type: pwdForm.type,
                    start: now,
                    end: now + hours * 3600,
                  }),
                });
                setMsg(`✅ Senha gerada: ${r.pwd} (válida até ${new Date(r.gmtExpired * 1000).toLocaleString('pt-BR')})`);
                setPwdForm((f) => ({ ...f, name: '' }));
                loadLockPeople();
              } catch (e2) { setMsg(`❌ ${e2.message}`); }
              finally { setSending(''); }
            }}>
              <input type="text" required maxLength={40} placeholder="Nome da senha (ex.: diarista)"
                aria-label="Nome da senha"
                value={pwdForm.name}
                onChange={(e) => setPwdForm((f) => ({ ...f, name: e.target.value }))} />
              <div className="grid">
                <button type="button" className={pwdForm.type === 'once' ? 'active-opt' : ''} aria-pressed={pwdForm.type === 'once'}
                  onClick={() => setPwdForm((f) => ({ ...f, type: 'once' }))}>Uso único</button>
                <button type="button" className={pwdForm.type === 'multiple' ? 'active-opt' : ''} aria-pressed={pwdForm.type === 'multiple'}
                  onClick={() => setPwdForm((f) => ({ ...f, type: 'multiple' }))}>Com validade</button>
                {pwdForm.type === 'multiple' && (
                  <input type="number" min="1" max="720" required aria-label="Validade em horas"
                    value={pwdForm.hours}
                    onChange={(e) => setPwdForm((f) => ({ ...f, hours: e.target.value }))} />
                )}
                <button type="submit" className="power" disabled={!!sending || !pwdForm.name.trim()}>
                  {sending === 'pwd-create' ? 'Gerando...' : '🔑 Gerar senha'}
                </button>
              </div>
              <p className="hint">"Uso único" abre uma vez (janela ~6h). "Com validade" reutiliza até o fim da janela — revogável via clear code no teclado.</p>
            </form>
          </fieldset>
        </RemotePanel>
      )}

      {tab === 'vacuum' && (
        <RemotePanel title="Aspirador Maria" icon="🤖">
          <div className="vac-statusbar">
            <div className="sr-only" role="status" aria-live="polite">{vacSay}</div>
            <span className="vac-state">
              {vac ? (vac.statusLabel || `Estado ${vac.status}`) : '...'}
            </span>
            {vacWhere?.room && <span>📍 {vacWhere.room}</span>}
            {vac && (
              <span className={vac.battery < 20 ? 'warn' : ''}>
                🔋 {vac.battery}%{vac.status === 8 ? ' 🔌' : (vac.status === 2 || vac.status === 3) ? ' ⚡' : ''}
              </span>
            )}
            <button type="button" className="vac-refresh" disabled={!!sending} onClick={async () => {
              setSending('vac-refresh'); setMsg('');
              try { await loadVacuum(); setMsg('✅ Status atualizado'); }
              catch (e) { setMsg(`❌ ${e.message}`); }
              finally { setSending(''); }
            }}>{sending === 'vac-refresh' ? 'Atualizando...' : '🔄 Atualizar status'}</button>
          </div>

          {vac ? (
            <>
              <fieldset className="vac-field">
                <legend>Estado atual</legend>
                <dl className="vac-detail">
                  <div><dt>Estado</dt><dd>{vac.statusLabel || vac.status}</dd></div>
                  <div><dt>Carregamento</dt><dd>{vac.chargingLabel || '—'}</dd></div>
                  <div><dt>Bateria</dt><dd className={vac.battery < 20 ? 'warn' : ''}>{vac.battery}%</dd></div>
                  <div><dt>Tipo de varredura</dt><dd>{vac.sweepTypeLabel || vac.sweepType || '—'}</dd></div>
                  <div><dt>Área limpa (agora)</dt><dd>{vac.cleaningArea != null ? `${(vac.cleaningArea / 100).toFixed(0)} m²` : '—'}</dd></div>
                  <div><dt>Tempo (agora)</dt><dd>{vac.cleaningTime != null ? `${Math.round(vac.cleaningTime / 60)} min` : '—'}</dd></div>
                  <div><dt>Onde está</dt><dd>{vacWhere ? (vacWhere.room || 'área sem cômodo') : '—'}</dd></div>
                  <div><dt>Posição</dt><dd>{vac.position ? `x ${vac.position.x} · y ${vac.position.y} · ${vac.position.yawDeg}°` : '—'}</dd></div>
                  <div><dt>Falha</dt><dd className={vac.fault ? 'warn' : ''}>{vac.fault ? `código ${vac.fault}` : 'nenhuma'}</dd></div>
                </dl>
              </fieldset>

              <fieldset className="vac-field">
                <legend>Configuração atual</legend>
                <dl className="vac-detail">
                  <div><dt>Sucção</dt><dd>{vac.suctionLabel || vac.suction}</dd></div>
                  <div><dt>Tipo de limpeza</dt><dd>{vac.sweepMopTypeLabel || vac.sweepMopType}</dd></div>
                  <div><dt>Nível de água</dt><dd>{vac.waterLevel != null ? ({ 0: 'desligada', 1: 'baixa', 2: 'média', 3: 'alta' }[vac.waterLevel] ?? vac.waterLevel) : '—'}</dd></div>
                  <div><dt>Modo</dt><dd>{vac.modeLabel || vac.mode || '—'}</dd></div>
                  <div><dt>Passadas</dt><dd>{vac.cleanTimesLabel || '—'}</dd></div>
                  <div><dt>Varrer cantos</dt><dd>
                    <select value={vac.edgeSwing ? 1 : 0} disabled={!!sending} aria-label="Varrer cantos"
                      onChange={(e) => vacuumSet('edgeSwing', Number(e.target.value))}>
                      <option value={0}>Não</option><option value={1}>Sim</option>
                    </select>
                  </dd></div>
                  <div><dt>Freq. cantos</dt><dd>
                    <select value={vac.edgeSweepFreq ?? ''} disabled={!!sending} aria-label="Frequência de varredura de cantos"
                      onChange={(e) => vacuumSet('edgeSweepFreq', Number(e.target.value))}>
                      <option value={1}>a cada 7 varreduras</option><option value={2}>sempre</option>
                    </select>
                  </dd></div>
                  <div><dt>Pano instalado</dt><dd>{yn(vac.mopStatus)}</dd></div>
                </dl>
              </fieldset>

              <fieldset className="vac-field">
                <legend>Tapete</legend>
                <dl className="vac-detail">
                  <div><dt>Método</dt><dd>{vac.carpetMethodLabel || '—'}</dd></div>
                  <div><dt>Boost no tapete</dt><dd>{yn(vac.carpetBoost)}</dd></div>
                  <div><dt>Evitar tapete</dt><dd>{yn(vac.carpetAvoidance)}</dd></div>
                  <div><dt>Detectar tapete</dt><dd>{yn(vac.carpetDiscriminate)}</dd></div>
                </dl>
              </fieldset>

              <fieldset className="vac-field">
                <legend>Consumíveis</legend>
                <dl className="vac-detail">
                  <div><dt>Escova principal</dt><dd className={(vac.mainBrushLife ?? 100) <= 20 ? 'warn' : ''}>{vac.mainBrushLife ?? '—'}% · {vac.mainBrushLeft ?? '—'}h rest.</dd></div>
                  <div><dt>Escova lateral</dt><dd className={(vac.sideBrushLife ?? 100) <= 20 ? 'warn' : ''}>{vac.sideBrushLife ?? '—'}% · {vac.sideBrushLeft ?? '—'}h rest.</dd></div>
                  <div><dt>Filtro</dt><dd className={(vac.filterLife ?? 100) <= 20 ? 'warn' : ''}>{vac.filterLife ?? '—'}% · {vac.filterLeft ?? '—'}h rest.</dd></div>
                  <div><dt>Pano de mop</dt><dd className={(vac.mopPadLife ?? 100) <= 20 ? 'warn' : ''}>{vac.mopPadLife ?? '—'}% · {vac.mopPadLeft ?? '—'}h rest.</dd></div>
                </dl>
              </fieldset>

              <fieldset className="vac-field">
                <legend>Sistema</legend>
                <dl className="vac-detail">
                  <div><dt>Volume de voz</dt><dd>{vac.volume ?? '—'}%</dd></div>
                  <div><dt>Não perturbe</dt><dd>{vac.dndTime ? 'configurado' : 'desligado'}</dd></div>
                  <div><dt>Retomar após pausa</dt><dd>{yn(vac.sweepBreakSwitch)}</dd></div>
                  <div><dt>Estado estendido</dt><dd>{vac.statusExtendLabel || '—'}</dd></div>
                  <div><dt>Último índice de falha</dt><dd>{vac.faultIndex ?? 0}{vac.faultAt ? ` (${new Date(vac.faultAt * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })})` : ''}</dd></div>
                </dl>
              </fieldset>

              {vac.lifetime && (
                <fieldset className="vac-field">
                  <legend>Vida útil</legend>
                  <dl className="vac-detail">
                    <div><dt>Limpezas totais</dt><dd>{vac.lifetime.cleans}</dd></div>
                    <div><dt>Tempo total</dt><dd>{Math.round(vac.lifetime.timeMin / 60)}h{vac.lifetime.timeMin % 60}min</dd></div>
                    <div><dt>Área total</dt><dd>{vac.lifetime.areaM2.toLocaleString('pt-BR')} m²</dd></div>
                  </dl>
                </fieldset>
              )}

              {!!vac.history?.length && (
                <fieldset className="vac-field">
                  <legend>Últimas limpezas</legend>
                  <ul className="vac-rooms">
                    {vac.history.map((h, i) => (
                      <li key={i}>
                        {new Date(h.at * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                        {' — '}{h.durationMin}min · {h.areaM2}m²
                      </li>
                    ))}
                  </ul>
                </fieldset>
              )}
            </>
          ) : (
            <p className="loading">Carregando status...</p>
          )}

          <div className="grid" role="group" aria-label="Ações do aspirador">
            <button type="button" className="power" disabled={!!sending} onClick={() => vacuumAction('start', 'Iniciar limpeza')}>▶️ Iniciar</button>
            <button type="button" disabled={!!sending} onClick={() => vacuumAction('pause', 'Pausar')}>⏸️ Pausar</button>
            <button type="button" disabled={!!sending} onClick={() => vacuumAction('dock', 'Voltar pra base')}>🏠 Base</button>
            <button type="button" disabled={!!sending} onClick={() => vacuumAction('find', 'Localizar (bip)')}>📣 Achar</button>
          </div>

          <fieldset className="vac-field">
            <legend>Limpar um cômodo</legend>
            <p className="hint">Escolha o cômodo e mande aspirar só ele.</p>
            <label className="remote-pick">
              Cômodo a limpar
              <select value={vacRoomSel} disabled={!!sending || !vacRooms.length}
                onChange={(e) => setVacRoomSel(e.target.value)}>
                <option value="">Escolha o cômodo…</option>
                {vacRooms.map((r) => (
                  <option key={r.id} value={r.id}>{r.room_name || `Cômodo ${r.id}`}</option>
                ))}
              </select>
            </label>
            <button type="button" className="power" disabled={!!sending || !vacRoomSel}
              onClick={async () => {
                setSending('vac-cleanroom'); setMsg('');
                try {
                  const res = await api('/api/vacuum/clean-rooms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [Number(vacRoomSel)] }) });
                  const r = vacRooms.find((x) => x.id === Number(vacRoomSel));
                  setMsg(res.result?.started === false
                    ? '⚠️ comando aceito mas o aspirador não saiu — tente de novo'
                    : `▶️ limpeza iniciada em ${r?.room_name || `cômodo ${vacRoomSel}`}`);
                } catch (e) { setMsg(`❌ ${e.message}`); }
                finally { setSending(''); }
              }}>🧹 Limpar cômodo</button>
          </fieldset>

          <fieldset className="vac-field">
            <legend>Potência de sucção</legend>
            <div className="grid">
              {[['1', 'Silêncio'], ['2', 'Básica'], ['3', 'Forte'], ['4', 'Máxima']].map(([v, label]) => (
                <button key={v} type="button" className={String(vac?.suction) === v ? 'active-opt' : ''} disabled={!!sending}
                  aria-pressed={String(vac?.suction) === v}
                  onClick={() => vacuumSet('suction', +v)}>{label}</button>
              ))}
            </div>
          </fieldset>

          <fieldset className="vac-field">
            <legend>Tipo de limpeza</legend>
            <div className="grid">
              {[['1', 'Varrer'], ['2', 'Passar pano'], ['3', 'Varrer + pano'], ['4', 'Varre depois pano']].map(([v, label]) => (
                <button key={v} type="button" className={String(vac?.sweepMopType) === v ? 'active-opt' : ''} disabled={!!sending}
                  aria-pressed={String(vac?.sweepMopType) === v}
                  onClick={() => vacuumSet('sweepMopType', +v)}>{label}</button>
              ))}
            </div>
          </fieldset>

          <fieldset className="vac-field">
            <legend>Passadas</legend>
            <div className="grid">
              {[['1', 'Uma vez'], ['2', 'Duas vezes']].map(([v, label]) => (
                <button key={v} type="button" className={String(vac?.cleanTimes) === v ? 'active-opt' : ''} disabled={!!sending}
                  aria-pressed={String(vac?.cleanTimes) === v}
                  onClick={() => vacuumSet('cleanTimes', +v)}>{label}</button>
              ))}
            </div>
          </fieldset>

          <fieldset className="vac-field">
            <legend>Nível de água (pano)</legend>
            <div className="grid">
              {[['0', 'Desligado'], ['1', 'Nível 1'], ['2', 'Nível 2'], ['3', 'Nível 3']].map(([v, label]) => (
                <button key={v} type="button" className={String(vac?.waterLevel) === v ? 'active-opt' : ''} disabled={!!sending}
                  aria-pressed={String(vac?.waterLevel) === v}
                  onClick={() => vacuumSet('water', +v)}>{label}</button>
              ))}
            </div>
          </fieldset>

          <fieldset className="vac-field">
            <legend>Cômodos mapeados ({vacRooms.length})</legend>
            <ul className="vac-rooms">
              {vacRooms.map((r) => (
                <li key={r.id}>
                  <span>
                    Cômodo {r.id}{r.room_name ? ` — ${r.room_name}` : ''}
                    <span className="vac-room-cfg">
                      <label>
                        Sucção
                        <select value={r.fan_level} disabled={!!sending}
                          aria-label={`Sucção de ${r.room_name || `cômodo ${r.id}`}`}
                          onChange={async (e) => {
                            setSending(`vac-roomcfg-${r.id}`); setMsg('');
                            try {
                              await api('/api/vacuum/rooms/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: r.id, fan_level: +e.target.value }) });
                              setMsg(`✅ sucção de ${r.room_name || `cômodo ${r.id}`} → ${{ '1': 'Silêncio', '2': 'Básica', '3': 'Forte', '4': 'Máxima' }[e.target.value]}`);
                            } catch (err) { setMsg(`❌ ${err.message}`); }
                            finally { setSending(''); loadVacuum(); }
                          }}>
                          {[['1', 'Silêncio'], ['2', 'Básica'], ['3', 'Forte'], ['4', 'Máxima']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                      </label>
                      <label>
                        Água
                        <select value={r.water_level} disabled={!!sending}
                          aria-label={`Água de ${r.room_name || `cômodo ${r.id}`}`}
                          onChange={async (e) => {
                            setSending(`vac-roomcfg-${r.id}`); setMsg('');
                            try {
                              await api('/api/vacuum/rooms/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: r.id, water_level: +e.target.value }) });
                              setMsg(`✅ água de ${r.room_name || `cômodo ${r.id}`} → ${{ '0': 'Desligada', '1': 'Nível 1', '2': 'Nível 2', '3': 'Nível 3' }[e.target.value]}`);
                            } catch (err) { setMsg(`❌ ${err.message}`); }
                            finally { setSending(''); loadVacuum(); }
                          }}>
                          {[['0', 'Desligada'], ['1', 'Nível 1'], ['2', 'Nível 2'], ['3', 'Nível 3']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                      </label>
                    </span>
                  </span>
                  <span>
                    <button type="button" className="link" title="Limpar este cômodo" aria-label={`Limpar ${r.room_name || `cômodo ${r.id}`}`} disabled={!!sending}
                      onClick={async () => {
                        setSending(`vac-cleanroom-${r.id}`); setMsg('');
                        try {
                          const res = await api('/api/vacuum/clean-rooms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [r.id] }) });
                          setMsg(res.result?.started === false
                            ? '⚠️ comando aceito mas o aspirador não saiu — tente de novo'
                            : `▶️ limpeza do cômodo ${r.id} iniciada`);
                        } catch (e) { setMsg(`❌ ${e.message}`); }
                        finally { setSending(''); }
                      }}>▶</button>
                    <button type="button" className="link" title="Renomear cômodo" aria-label={`Renomear ${r.room_name || `cômodo ${r.id}`}`} disabled={!!sending}
                      onClick={() => {
                        const name = window.prompt(`Novo nome para o cômodo ${r.id}:`, r.room_name || '');
                        if (!name) return;
                        api('/api/vacuum/rooms/rename', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: r.id, name }) })
                          .then(() => { setMsg(`✏️ cômodo ${r.id} renomeado`); loadVacuum(); })
                          .catch((e) => setMsg(`❌ ${e.message}`));
                      }}>✎</button>
                  </span>
                </li>
              ))}
              {!vacRooms.length && <li>Nenhum cômodo mapeado ainda</li>}
            </ul>
          </fieldset>

          <fieldset className="vac-field">
            <legend>Áreas restritas</legend>
            <p className="hint">
              {vacZones
                ? `${(vacZones.restricted?.forbidden_regions || []).length} áreas, ${(vacZones.walls?.restricted_walls || []).length} paredes virtuais`
                : '...'}
            </p>
            <button type="button" disabled={!!sending} onClick={async () => {
              setSending('vac-clearzones'); setMsg('');
              try {
                await api('/api/vacuum/zones', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
                setMsg('✅ Áreas restritas removidas'); loadVacuum();
              } catch (e) { setMsg(`❌ ${e.message}`); }
              finally { setSending(''); }
            }}>🗑️ Limpar restrições</button>
          </fieldset>

          <fieldset className="vac-field">
            <legend>Mapa</legend>
            <button type="button" disabled={!!sending} onClick={async () => {
              setSending('vac-map'); setMsg('');
              try {
                await api('/api/vacuum/map');
                setMapTs(Date.now());
                setMsg('✅ Mapa atualizado');
              } catch (e) { setMsg(`❌ ${e.message}`); }
              finally { setSending(''); }
            }}>{sending === 'vac-map' ? 'Baixando...' : '🗺️ Atualizar mapa'}</button>
            {mapTs > 0 && (
              <img className="vac-map" src={`/api/vacuum/map.png?t=${mapTs}`}
                alt={`Mapa da casa: ${vacRooms.length} cômodos (${vacRooms.map(r => r.room_name || `cômodo ${r.id}`).join(', ')})`} />
            )}
          </fieldset>
        </RemotePanel>
      )}

      {tab === 'ir' && (
        <RemotePanel title="Todos os Controles" icon="🎮">
          <p className="hint">Escolha o aparelho — aparecem todos os botões reais do controle (ar, TV, aromatizador, receptor...)</p>
          <label className="remote-pick">
            Aparelho
            <select value={irRemote} onChange={(e) => loadIrButtons(e.target.value)}>
              <option value="">Escolha...</option>
              {allRemotes.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </label>
          <div className="grid ir-buttons">
            {irButtons.map((b) => (
              <button key={b.name} type="button" disabled={!!sending} onClick={() => sendIr(b.name)}>
                {sending === `ir-${b.name}` ? '...' : (b.name || '').trim()}
              </button>
            ))}
          </div>
          {irRemote && !irButtons.length && !sending && <p className="hint">Nenhum botão cadastrado nesse controle.</p>}
        </RemotePanel>
      )}

      {tab === 'home' && (
        <RemotePanel title="Luzes e Tomadas" icon="💡">
          <button type="button" className="apply" disabled={!!sending} onClick={async () => {
            setSending('home-refresh'); setMsg('');
            try { await loadHome(); setMsg('✅ Estados atualizados'); }
            catch (e) { setMsg(`❌ ${e.message}`); }
            finally { setSending(''); }
          }}>
            {sending === 'home-refresh' ? 'Atualizando...' : '🔄 Atualizar estados'}
          </button>
          {home.map((d) => {
            const st = homeStatus[d.name] || {};
            const caps = d.capabilities || {};
            const channels = caps.switches > 1 ? [1, 2] : [null];
            return (
              <fieldset key={d.deviceId}>
                <legend>
                  {d.name}{' '}
                  <span className={d.online ? 'on' : 'off'}>{d.online ? '● online' : '○ offline'}</span>
                </legend>
                <div className="dev-actions">
                  {channels.map((ch) => {
                    const key = caps.switches > 1
                      ? (ch === 1 ? 'main' : 'switch_2')
                      : (d.category === 'light' ? 'switch_led' : 'main');
                    const isOn = st[key];
                    return (
                      <button
                        key={ch || 'main'}
                        type="button"
                        className={`toggle ${isOn ? 'on' : ''}`}
                        disabled={!!sending || !d.online}
                        aria-pressed={!!isOn}
                        onClick={() => homeCmd(d.name, { on: !isOn, channel: ch })}
                      >
                        {caps.switches > 1 ? `Canal ${ch}` : isOn ? 'Ligado' : 'Desligado'}
                      </button>
                    );
                  })}
                </div>
                {d.category === 'light' && (
                  <div className="dev-light">
                    <label>
                      Brilho
                      <input type="range" min="10" max="1000" defaultValue={st.bright || 500}
                        onChange={(e) => homeCmd(d.name, { bright: Number(e.target.value) })} />
                    </label>
                    <label>
                      Cor (quente ↔ frio)
                      <input type="range" min="0" max="1000" defaultValue={st.temp || 500}
                        onChange={(e) => homeCmd(d.name, { temp: Number(e.target.value) })} />
                    </label>
                  </div>
                )}
                {st.energy && (
                  <p className="hint">⚡ {st.energy.powerW}W · {st.energy.voltageV}V</p>
                )}
              </fieldset>
            );
          })}
          {!home.length && <p className="hint">Nenhum dispositivo encontrado.</p>}
        </RemotePanel>
      )}

      {tab === 'scenes' && (
        <RemotePanel title="Cenas e Automações" icon="🎬">
          <button type="button" className="apply" disabled={!!sending} onClick={async () => {
            setSending('scenes-refresh'); setMsg('');
            try { await api('/api/scenes').then((r) => setScenes(r.scenes || [])); setMsg('✅ Cenas atualizadas'); }
            catch (e) { setMsg(`❌ ${e.message}`); }
            finally { setSending(''); }
          }}>
            🔄 Atualizar lista
          </button>
          <ul className="scene-list">
            {scenes.map((s) => (
              <li key={s.ruleId} className="scene-item">
                <div className="scene-row">
                  <button
                    type="button"
                    className={`toggle ${s.enabled ? 'on' : ''}`}
                    style={{ flex: '0 0 5.5rem', minWidth: 0 }}
                    aria-pressed={s.enabled}
                    disabled={sending === `scene-${s.ruleId}`}
                    onClick={() => sceneAct('/api/scenes/toggle', { ruleId: s.ruleId, enabled: !s.enabled }, `✅ ${s.name.trim()} ${s.enabled ? 'desativada' : 'ativada'}`)}
                  >
                    {s.enabled ? 'Ativa' : 'Inativa'}
                  </button>
                  <button type="button" className="scene-name" onClick={() => toggleSceneDetail(s)}
                    aria-expanded={!!sceneDetail[s.ruleId]}>
                    {s.name.trim()}
                    <span className="scene-sub">{s.actions} ações · {s.location}</span>
                  </button>
                  <button type="button" className="link" title="Disparar agora" aria-label={`Disparar ${s.name.trim()} agora`}
                    disabled={sending === `scene-${s.ruleId}`}
                    onClick={() => sceneAct('/api/scenes/run', { name: s.name }, `▶ ${s.name.trim()} disparada`)}>▶</button>
                  <button type="button" className="link" title="Renomear" aria-label={`Renomear ${s.name.trim()}`}
                    onClick={() => {
                      const name = window.prompt('Novo nome da cena:', s.name.trim());
                      if (name && name !== s.name.trim()) sceneAct('/api/scenes/rename', { ruleId: s.ruleId, gid: s.gid, name }, `✅ renomeada para "${name}"`);
                    }}>✎</button>
                  <button type="button" className="link danger" title="Apagar cena" aria-label={`Apagar cena ${s.name.trim()}`}
                    disabled={sending === `scene-${s.ruleId}`}
                    onClick={() => {
                      if (window.confirm(`Apagar a cena "${s.name.trim()}"?`)) sceneAct('/api/scenes/delete', { ruleId: s.ruleId }, `🗑 ${s.name.trim()} apagada`);
                    }}>🗑</button>
                </div>
                {sceneDetail[s.ruleId] && (
                  <>
                    <ul className="scene-actions">
                      {sceneDetail[s.ruleId].actions.map((a, i) => (
                        <li key={i}>
                          <span>{i + 1}. {a}</span>
                          <button type="button" className="link danger" title="Remover ação" aria-label={`Remover ação ${i + 1} de ${s.name.trim()}`}
                            onClick={() => sceneActionDel(s, i, a)}>🗑</button>
                        </li>
                      ))}
                    </ul>
                    <div className="scene-add">
                      <button type="button" className="link"
                        onClick={() => {
                          const secs = window.prompt('Aguardar quantos segundos?', '30');
                          if (secs != null) sceneActionAdd(s, { type: 'delay', seconds: Number(secs) % 60, minutes: Math.floor(Number(secs) / 60) });
                        }}>+ delay</button>
                      <button type="button" className="link"
                        onClick={() => sceneActionAdd(s, { type: 'push' })}>+ notificação</button>
                      <button type="button" className="link"
                        onClick={() => {
                          const outras = scenes.filter((o) => o.ruleId !== s.ruleId);
                          const idx = window.prompt(`Copiar ação de qual cena?\n${outras.map((o, i) => `${i}: ${o.name.trim()}`).join('\n')}`, '0');
                          if (idx == null) return;
                          const src = outras[Number(idx)];
                          if (!src) return;
                          api(`/api/scenes/${src.ruleId}/detail?gid=${src.gid}`).then((r) => {
                            const ai = window.prompt(`Qual ação copiar?\n${r.scene.actions.map((a, i) => `${i}: ${a}`).join('\n')}`, '0');
                            if (ai != null) sceneActionAdd(s, { type: 'clone', fromRuleId: src.ruleId, actionIndex: Number(ai) });
                          }).catch((e) => setMsg(`❌ ${e.message}`));
                        }}>+ copiar ação</button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
          {!scenes.length && <p className="hint">Nenhuma cena encontrada.</p>}
        </RemotePanel>
      )}

      {tab === 'account' && account && (
        <RemotePanel title="Configurações da Conta" icon="⚙️">
          <fieldset>
            <legend>Usuário</legend>
            <dl className="vac-detail">
              <dt>Email</dt><dd>{account.user.email}</dd>
              <dt>UID</dt><dd>{account.user.uid}</dd>
              <dt>Fuso horário</dt><dd>{account.user.timezoneId}</dd>
              <dt>Unidade de temp.</dt><dd>{account.user.tempUnit === 1 ? '°C' : '°F'}</dd>
            </dl>
            <div className="dev-actions" style={{ marginTop: '0.6rem' }}>
              <button type="button" className="toggle" onClick={() => {
                const tz = window.prompt('Timezone (ex.: America/Sao_Paulo):', account.user.timezoneId);
                if (tz) accountAct('/api/account/settings', { timezoneId: tz }, `✅ timezone → ${tz}`);
              }}>Mudar fuso</button>
              <button type="button" className="toggle" onClick={() =>
                accountAct('/api/account/settings', { tempUnit: account.user.tempUnit === 1 ? 2 : 1 }, `✅ unidade → ${account.user.tempUnit === 1 ? '°F' : '°C'}`)
              }>Alternar °C/°F</button>
            </div>
          </fieldset>
          {account.homes.map((h) => (
            <fieldset key={h.gid}>
              <legend>
                {h.name}
                <button type="button" className="link" aria-label={`Renomear casa ${h.name}`} onClick={() => {
                  const name = window.prompt('Nome da casa:', h.name);
                  if (name) accountAct('/api/account/home', { gid: h.gid, name }, `✅ casa → "${name}"`);
                }}> ✎</button>
              </legend>
              <dl className="vac-detail">
                <dt>Local</dt><dd>{h.geoName || '—'}</dd>
                <dt>gid</dt><dd>{h.gid}</dd>
              </dl>
              <ul className="room-list">
                {(account.rooms[h.gid] || []).map((r) => (
                  <li key={r.id}>
                    {r.name}
                    <button type="button" className="link" onClick={() => {
                      const name = window.prompt('Nome do cômodo:', r.name.trim());
                      if (name) accountAct('/api/account/room', { roomId: r.id, name }, `✅ cômodo → "${name}"`);
                    }}>✎</button>
                  </li>
                ))}
                {!(account.rooms[h.gid] || []).length && <li className="hint">sem cômodos cadastrados</li>}
              </ul>
            </fieldset>
          ))}
        </RemotePanel>
      )}

      {tab === 'thermo' && (
        <RemotePanel title="Sensor de Temperatura" icon="🌡️">
          <p className="hint">Sensor Xiaomi (Bluetooth) lido direto pelo Mac — sem app nem gateway. A leitura pode levar até 1 minuto.</p>
          <button type="button" className="apply" disabled={thermoLoading} onClick={loadThermo}>
            {thermoLoading ? 'Lendo sensor...' : '🔄 Atualizar leitura'}
          </button>
          {/* regiao live precisa existir sempre (vazia) pra VoiceOver anunciar quando o texto chega */}
          <div className="sr-only" role="status" aria-live="polite">{thermoSay}</div>
          {thermo && (
            <div className="thermo-readout">
              <div className="thermo-big">
                <span className="thermo-val">{thermo.temp != null ? `${thermo.temp.toFixed(1)}°C` : '—'}</span>
                <span className="thermo-lab">Temperatura</span>
              </div>
              <div className="thermo-big">
                <span className="thermo-val">{thermo.hum != null ? `${thermo.hum.toFixed(0)}%` : '—'}</span>
                <span className="thermo-lab">Umidade</span>
              </div>
            </div>
          )}
          {thermo && (
            <dl className="vac-detail" style={{ marginTop: 10 }}>
              {thermo.battery != null && <><dt>Bateria do sensor</dt><dd>{thermo.battery}%</dd></>}
              {thermo.rssi != null && <><dt>Sinal Bluetooth</dt><dd>{thermo.rssi} dBm</dd></>}
              <dt>Lida em</dt><dd>{new Date(thermo.at).toLocaleTimeString('pt-BR')}</dd>
            </dl>
          )}
        </RemotePanel>
      )}

      </main>
      <div className="sr-only" role="status" aria-live="polite">{sayPolite}</div>
      <div className="sr-only" role="alert">{sayAssertive}</div>
      {msg && <p className="toast">{msg}</p>}
    </div>
  );
}
