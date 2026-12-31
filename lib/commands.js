/** Comandos curados — TV e Ar condicionado.
 *  Botões são listas de candidatos: o 1º que existir no remoto é enviado.
 *  Cobre os templates Tuya (On/Off, Volume Up, M_T_S) e os aprendidos
 *  (power, volume mais, F22, Desligar...). */

const TV = {
  remote: 'TV sala',
  remotes: [
    'TV sala', 'TV 2', 'tv Suíte master', 'tv quarto', 'net sala',
    'Tcl comandos', 'Tcl especiais',
  ],
  commands: [
    { id: 'power', label: 'Power', icon: '⏻', button: ['On/Off', 'power'] },
    { id: 'volume_up', label: 'Vol +', icon: '🔊', button: ['Volume Up', 'volume mais'] },
    { id: 'volume_down', label: 'Vol −', icon: '🔉', button: ['Volume Down', 'volume menos'] },
    { id: 'mute', label: 'Mudo', icon: '🔇', button: ['mute', 'mudo'] },
    { id: 'channel_up', label: 'Canal +', icon: '▲', button: ['Channel Up', 'canal mais'] },
    { id: 'channel_down', label: 'Canal −', icon: '▼', button: ['Channel Down', 'canal menos'] },
    { id: 'ok', label: 'OK', icon: '✓', button: ['OK', 'selecionar', 'enter'] },
    { id: 'menu', label: 'Menu', icon: '☰', button: ['Menu', 'menu'] },
    { id: 'nav_up', label: '↑', icon: '↑', button: ['Navigate Up', 'seta cima', 'seta sima'] },
    { id: 'nav_down', label: '↓', icon: '↓', button: ['Navigate Down', 'seta baixo'] },
    { id: 'nav_left', label: '←', icon: '←', button: ['Navigate Left'] },
    { id: 'nav_right', label: '→', icon: '→', button: ['Navigate Right'] },
  ],
};

const AC = {
  remote: 'Ar Condicionado sala',
  remotes: [
    'Ar Condicionado sala', 'Ar Condicionado quarto', 'Ar Condicionado suíte master',
    'Ar Condicionado escritório', 'Ar-condicionado Lívia',
    'ar quarto de baixo', 'Ar quarto Livia', 'Ar quarto Felipe',
    'Fujitsu sala', 'fujitsu quarto', 'Fujitsu Livia', 'gree', 'Gree especiais',
  ],
  brand: 'Gree',
  modes: [
    { id: 'cool', label: 'Frio', value: 0 },
    { id: 'heat', label: 'Quente', value: 1 },
    { id: 'fan', label: 'Ventilar', value: 2 },
    { id: 'auto', label: 'Auto', value: 3 },
    { id: 'dry', label: 'Seco', value: 4 },
  ],
  fanSpeeds: [
    { id: 0, label: 'Auto' },
    { id: 1, label: 'Baixa' },
    { id: 2, label: 'Média' },
    { id: 3, label: 'Alta' },
  ],
  tempMin: 16,
  tempMax: 30,
  powerOn: ['power on', 'power', 'Auto 22', 'F22'],
  powerOff: ['power off', 'Desligar', 'desligar'],

  /** Candidatos de tecla IR por modo: template Tuya M_T_S → Fujitsu → gree. */
  buildKeys(mode, temp, fan) {
    switch (mode) {
      case 0: return [`M0_T${temp}_S${fan}`, `F${temp}`, `f${temp}`, 'turbo frio'];
      case 1: return [`M1_T${temp}_S${fan}`, `Q${temp}`, `q ${temp}`, `q${temp}`, 'turbo quente'];
      case 2: return [`M3_S${fan}`, `M2_S${fan}`, 'Ventilar', 'ventilar', 'V auto'];
      case 3: return [`M2_T${temp}_S${fan}`, `Auto ${temp}`, `auto ${temp}`, 'Auto 22'];
      case 4: return [`M4_T${temp}_S${fan}`, 'Desumidificar', 'desumidificar'];
      default: throw new Error(`Modo AC "${mode}" inválido (0=frio 1=quente 2=ventilar 3=auto 4=seco)`);
    }
  },
};

function getCatalog() {
  return {
    tv: {
      remote: TV.remote,
      remotes: TV.remotes,
      commands: TV.commands.map(({ id, label, icon }) => ({ id, label, icon })),
    },
    ac: {
      remote: AC.remote,
      remotes: AC.remotes,
      brand: AC.brand,
      modes: AC.modes,
      fanSpeeds: AC.fanSpeeds,
      tempMin: AC.tempMin,
      tempMax: AC.tempMax,
    },
  };
}

function resolveTvButton(commandId) {
  const cmd = TV.commands.find((c) => c.id === commandId);
  if (!cmd) throw new Error(`Comando TV "${commandId}" inválido`);
  return cmd.button;
}

function resolveAcAction(action, { mode = 0, temp = 22, fan = 0 } = {}) {
  if (action === 'on') return AC.powerOn;
  if (action === 'off') return AC.powerOff;
  if (action === 'set') return AC.buildKeys(mode, temp, fan);
  throw new Error(`Ação AC "${action}" inválida — use on, off ou set`);
}

module.exports = { TV, AC, getCatalog, resolveTvButton, resolveAcAction };
