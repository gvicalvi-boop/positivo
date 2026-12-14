#!/usr/bin/env node
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });

const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');
const service = require('../lib/service');
const { getCatalog } = require('../lib/commands');

const server = new McpServer({
  name: 'casa-inteligente-pcuirn',
  version: '1.1.0',
});

function tool(name, description, schema, handler) {
  server.registerTool(name, { description, inputSchema: schema }, async (args) => {
    try {
      const result = await handler(args);
      return {
        content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result, null, 2) }],
      };
    } catch (err) {
      return { content: [{ type: 'text', text: `Erro: ${err.message}` }], isError: true };
    }
  });
}

const catalog = getCatalog();

// ── TV ──────────────────────────────────────────
tool('tv_power', 'Liga/desliga a TV', {}, () => service.sendTv('power'));
tool('tv_volume_up', 'Volume +', {}, () => service.sendTv('volume_up'));
tool('tv_volume_down', 'Volume −', {}, () => service.sendTv('volume_down'));
tool('tv_mute', 'Mudo', {}, () => service.sendTv('mute'));
tool('tv_channel_up', 'Canal +', {}, () => service.sendTv('channel_up'));
tool('tv_channel_down', 'Canal −', {}, () => service.sendTv('channel_down'));
tool('tv_ok', 'Botão OK da TV', {}, () => service.sendTv('ok'));
tool('tv_menu', 'Menu da TV', {}, () => service.sendTv('menu'));

const AC_REMOTES = [
  'Ar Condicionado sala', 'Ar Condicionado quarto', 'Ar Condicionado suíte master',
  'Ar Condicionado escritório', 'Ar-condicionado Lívia',
  'Fujitsu sala', 'fujitsu quarto', 'Fujitsu Livia', 'gree',
];

tool(
  'tv_send',
  'Envia comando da TV. remote: "TV sala" (padrão), "TV 2", "tv Suíte master", "tv quarto", "net sala"',
  {
    command: z.enum(catalog.tv.commands.map((c) => c.id)).describe('ID do comando'),
    remote: z.string().optional().describe('Nome do remoto (padrão "TV sala")'),
  },
  ({ command, remote }) => service.sendTv(command, remote || 'TV sala')
);

tool(
  'ir_send',
  'Envia qualquer botão de qualquer controle IR pelo nome (ex.: remote "Aromatizador" button "On off")',
  {
    remote: z.string().describe('Nome do remoto/dispositivo IR'),
    button: z.string().describe('Nome do botão, como aparece na lista'),
  },
  ({ remote, button }) => service.sendIr(remote, button).then((r) => `${r.remote}: "${r.button}" enviado`)
);

tool(
  'ir_buttons',
  'Lista os botões disponíveis de um controle IR',
  { remote: z.string().describe('Nome do remoto') },
  ({ remote }) => service.getButtons(remote)
);

// ── Ar condicionado ─────────────────────────────
tool(
  'ac_power_on',
  'Liga o ar condicionado',
  { remote: z.enum(AC_REMOTES).optional().describe('Remoto do cômodo (padrão "Ar Condicionado sala")') },
  ({ remote }) => service.sendAc({ action: 'on', remote })
);
tool(
  'ac_power_off',
  'Desliga o ar condicionado',
  { remote: z.enum(AC_REMOTES).optional() },
  ({ remote }) => service.sendAc({ action: 'off', remote })
);

tool(
  'ac_set',
  'Define modo, temperatura e ventilador do ar',
  {
    mode: z.number().min(0).max(4).describe('0=frio 1=quente 2=ventilar 3=auto 4=seco'),
    temp: z.number().min(16).max(30).default(22).describe('Temperatura °C (ignorado no modo ventilar)'),
    fan: z.number().min(0).max(3).default(0).describe('0=auto 1=baixa 2=média 3=alta'),
    remote: z.enum(AC_REMOTES).optional().describe('Remoto do cômodo (padrão "Ar Condicionado sala")'),
  },
  ({ mode, temp, fan, remote }) => service.sendAc({ action: 'set', mode, temp, fan, remote })
);

tool(
  'ac_set_temperature',
  'Define temperatura do ar (modo frio, 22°C padrão)',
  {
    temp: z.number().min(16).max(30).describe('Temperatura em °C'),
    remote: z.enum(AC_REMOTES).optional(),
  },
  ({ temp, remote }) => service.sendAc({ action: 'set', mode: 0, temp, fan: 0, remote })
);

tool(
  'ac_set_mode',
  'Define modo do ar condicionado',
  {
    mode: z.enum(['cool', 'heat', 'fan', 'auto', 'dry']).describe('Modo do ar'),
    temp: z.number().min(16).max(30).optional().describe('Temperatura (não usar em fan)'),
    remote: z.enum(AC_REMOTES).optional(),
  },
  ({ mode, temp, remote }) => {
    const map = { cool: 0, heat: 1, fan: 2, auto: 3, dry: 4 };
    return service.sendAc({ action: 'set', mode: map[mode], temp: temp || 22, fan: 0, remote });
  }
);

// ── Fechadura ───────────────────────────────────
tool('lock_status', 'Status da fechadura: porta, bateria e alarmes', {}, () => service.getLockStatus());

tool(
  'lock_unlock',
  'Destranca a fechadura. Requer que alguém acione o pedido de abertura remota no teclado físico — a ferramenta espera por ele até o timeout.',
  {
    timeout: z.number().min(5).max(600).default(240).describe('Segundos esperando o pedido no teclado'),
  },
  ({ timeout }) =>
    service.unlockLock(timeout * 1000).then((r) =>
      r.opened
        ? 'Fechadura destrancada!'
        : r.countdown
          ? 'Comando aceito, mas a porta não reportou "open" — verifique fisicamente'
          : 'Nenhum pedido de abertura acionado no teclado dentro do tempo'
    )
);

tool('lock_members', 'Lista os membros da fechadura (nome, contato, métodos de unlock por pessoa)', {}, () => service.getLockMembers());

tool(
  'lock_passwords',
  'Lista senhas temporárias da fechadura. type: "multiple" (com validade, uso repetido) | "once" (uso único). status: 1=a usar, 2=usada, 3=expirada (default 0=todas)',
  {
    type: z.enum(['multiple', 'once']).default('multiple'),
    status: z.number().min(0).max(3).default(0),
  },
  ({ type, status }) => service.getLockPasswords(type, status)
);

tool(
  'lock_create_password',
  'Gera senha temporária offline da fechadura. type "once" = uso único (janela ~6h fixa do servidor); "multiple" = reutilizável dentro da janela start→end. Retorna o código numérico para digitar no teclado.',
  {
    name: z.string().describe('Rótulo da senha, ex.: "diarista quarta"'),
    type: z.enum(['once', 'multiple']).default('once'),
    start: z.number().describe('Início da validade (epoch s)'),
    end: z.number().describe('Fim da validade (epoch s)'),
    mobile: z.string().optional(),
    countryCode: z.string().default('55'),
  },
  (opts) => service.createLockPassword(opts)
);

tool(
  'lock_revoke_password',
  'Revoga uma senha temporária do tipo "multiple" pelo pwdId. Retorna um clear code — digitando-o no teclado a fechadura apaga a senha. Senhas "once" não revogam (expiram ou são usadas).',
  { pwdId: z.string() },
  ({ pwdId }) => service.revokeLockPassword(pwdId)
);

// ── Cenas ───────────────────────────────────────
tool('list_scenes', 'Lista as cenas/automações da casa', {}, () =>
  service.getScenes().then((scenes) => scenes.map((s) => `- ${s.name} (${s.location})`).join('\n'))
);

tool(
  'scene_run',
  'Dispara uma cena/automação pelo nome (ex.: "sala frio 23")',
  { name: z.string().describe('Nome da cena') },
  ({ name }) => service.runScene(name).then((s) => `Cena "${s.name}" disparada`)
);

tool(
  'scene_toggle',
  'Ativa ou desativa uma cena/automação pelo ruleId',
  {
    ruleId: z.string().describe('ID da regra (vem de list_scenes)'),
    enabled: z.boolean().describe('true = ativa, false = desativa'),
  },
  ({ ruleId, enabled }) => service.setSceneEnabled(ruleId, enabled).then(() => `cena ${enabled ? 'ativada' : 'desativada'}`)
);

tool(
  'scene_detail',
  'Detalhe de uma cena: ações que ela executa, condições, estado',
  {
    ruleId: z.string(),
    gid: z.number().describe('groupId da casa (vem de list_scenes)'),
  },
  ({ ruleId, gid }) => service.getSceneDetail(gid, ruleId)
);

tool(
  'scene_rename',
  'Renomeia uma cena',
  {
    ruleId: z.string(),
    gid: z.number(),
    name: z.string().describe('Novo nome'),
  },
  ({ ruleId, gid, name }) => service.renameScene(gid, ruleId, name).then(() => `renomeada para "${name}"`)
);

tool(
  'scene_delete',
  'Apaga uma cena permanentemente',
  { ruleId: z.string() },
  ({ ruleId }) => service.deleteScene(ruleId).then(() => 'cena apagada')
);

tool(
  'scene_action_remove',
  'Remove uma ação de uma cena pelo índice (vem de scene_detail)',
  { gid: z.number(), ruleId: z.string(), index: z.number() },
  ({ gid, ruleId, index }) => service.removeSceneAction(gid, ruleId, index).then((a) => `removida: ${a?.extraProperty?.keyName || a?.actionExecutor}`)
);

tool(
  'scene_action_add',
  'Adiciona ação na cena. type: "delay" (seconds/minutes), "push" (notificação), "clone" (fromRuleId+actionIndex — copia ação de outra cena, ex.: botão IR)',
  {
    gid: z.number(), ruleId: z.string(),
    type: z.enum(['delay', 'push', 'clone']),
    seconds: z.number().optional(), minutes: z.number().optional(),
    fromRuleId: z.string().optional(), actionIndex: z.number().optional(),
  },
  ({ gid, ruleId, ...spec }) => service.addSceneAction(gid, ruleId, spec).then(() => 'ação adicionada')
);

// ── Conta ───────────────────────────────────────
tool('account_info', 'Configurações da conta: usuário, unidades, timezone, casas e cômodos', {}, () => service.getAccount());

tool(
  'account_rename_home',
  'Renomeia uma casa/lar da conta',
  { gid: z.number(), name: z.string() },
  ({ gid, name }) => service.renameHome(gid, name).then(() => `casa renomeada para "${name}"`)
);

tool(
  'account_rename_room',
  'Renomeia um cômodo da conta',
  { roomId: z.number(), name: z.string() },
  ({ roomId, name }) => service.renameRoom(roomId, name).then(() => `cômodo renomeado para "${name}"`)
);

// ── Devices (luzes, interruptores, tomadas) ─────
tool('device_list', 'Lista devices controláveis (lâmpadas, interruptores, tomadas) com capacidades', {}, () =>
  service.getSmartDevices().then((list) =>
    list
      .map((d) => {
        const c = d.capabilities;
        const extras = [
          c.switches > 1 ? `${c.switches} canais` : '',
          c.bright ? 'brilho' : '',
          c.temp ? 'temp.cor' : '',
          c.color ? 'RGB' : '',
          c.energy ? 'energia' : '',
        ].filter(Boolean).join(', ');
        return `- ${d.name} [${d.category}] ${d.online ? 'online' : 'OFFLINE'}${extras ? ' | ' + extras : ''}`;
      })
      .join('\n')
  )
);

tool(
  'device_control',
  'Controla um device pelo nome: liga/desliga, brilho, temperatura de cor, RGB, canal',
  {
    name: z.string().describe('Nome do device (ex.: "Luz quarto")'),
    on: z.boolean().optional().describe('Ligar/desligar'),
    channel: z.number().min(1).max(3).optional().describe('Canal do interruptor (default 1)'),
    bright: z.number().min(10).max(1000).optional().describe('Brilho 10-1000'),
    temp: z.number().min(0).max(1000).optional().describe('Temperatura de cor 0-1000'),
    color: z.object({ h: z.number().min(0).max(360), s: z.number().min(0).max(1000), v: z.number().min(0).max(1000) }).optional().describe('Cor HSV'),
    countdown: z.number().min(0).optional().describe('Desligar em N segundos'),
  },
  ({ name, ...cmd }) =>
    service.controlDevice(name, cmd).then((r) => `${r.device}: enviado ${JSON.stringify(r.sent)}`)
);

tool(
  'device_status',
  'Status de um device: estado dos switches, brilho, consumo de energia',
  { name: z.string().describe('Nome do device') },
  ({ name }) => service.getSmartDeviceStatus(name)
);

// ── Aspirador (Maria — Xiaomi S20) ──────────────
tool('vacuum_status', 'Status do aspirador: bateria, estado, sucção, área/tempo de limpeza, consumíveis', {}, () => service.getVacuumStatus());

tool(
  'vacuum_action',
  'Ação do aspirador: start | pause | stop | dock | resume | find | onlySweep | mop | sweepMop',
  { action: z.enum(['start', 'pause', 'stop', 'dock', 'resume', 'find', 'onlySweep', 'mop', 'sweepMop']) },
  ({ action }) => service.vacuumAction(action).then(() => `${action} enviado`)
);

tool(
  'vacuum_set',
  'Ajusta aspirador: suction 1-4, water 0-3, mode 1-4, sweepMopType 1-4, cleanTimes 1-2, edgeSwing/edgeSweepFreq (cantos: 0/1, freq 1-2), carpetMethod 0-2, carpetDiscriminate 0/1, volume 0-100, carpetBoost/carpetAvoidance/sweepBreakSwitch 0/1, dndSwitch/alarm/lock/mapControlSwitch 0|1, dndTime (janela de tempo codificada), sweepType 1-9',
  {
    prop: z.enum([
      'suction', 'water', 'mode', 'sweepMopType', 'cleanTimes',
      'edgeSwing', 'edgeSweepFreq', 'carpetMethod', 'carpetDiscriminate',
      'volume', 'carpetBoost', 'carpetAvoidance', 'sweepBreakSwitch',
      'dndSwitch', 'dndTime', 'sweepType', 'alarm', 'lock', 'mapControlSwitch',
    ]),
    value: z.number(),
  },
  ({ prop, value }) =>
    service.vacuumSet(prop, value).then((r) =>
      r?.applied === false ? `${prop}=${value} enviado mas NÃO aplicado (${JSON.stringify(r).slice(0, 120)})` : `${prop}=${value} enviado`
    )
);

tool('vacuum_rooms', 'Lista os cômodos mapeados do aspirador (id, nome, config por cômodo)', {}, () => service.getVacuumRooms());

tool('vacuum_zones', 'Áreas restritas e paredes virtuais atuais do mapa', {}, () => service.getVacuumZones());

tool(
  'vacuum_set_zones',
  'Define áreas restritas/paredes virtuais em coordenadas do mapa (mm). restricted = retângulos [[x1,y1,x2,y2],...] que o robô não pode aspirar; walls = linhas [[x1,y1,x2,y2],...] que ele não pode cruzar. Sobrescreve TODAS as zonas do tipo enviado; omita um campo para não alterá-lo.',
  {
    restricted: z.array(z.array(z.number()).length(4)).optional(),
    walls: z.array(z.array(z.number()).length(4)).optional(),
  },
  ({ restricted, walls }) =>
    service.vacuumSetZonesSimple(restricted ?? null, walls ?? null).then(() => 'zonas atualizadas')
);

tool('vacuum_map', 'Baixa e decodifica o mapa atual do aspirador (cômodos, base, origem). PNG salvo em storage/vacuum-map.png', {}, () => service.getVacuumMap());

tool('vacuum_maps', 'Lista os mapas permanentes salvos no aspirador e qual está ativo', {}, () => service.getVacuumMaps());

tool('vacuum_where', 'Onde o aspirador está agora: posição (x,y), cômodo atual (resolvido no mapa) e status', {}, () => service.getVacuumWhere());

tool(
  'vacuum_clean_rooms',
  'Inicia limpeza por cômodo no aspirador (lista de ids de cômodo do mapa, ex.: [8])',
  { ids: z.array(z.number().int()) },
  ({ ids }) => service.vacuumCleanRooms(ids)
);

tool(
  'vacuum_rename_room',
  'Renomeia um cômodo do mapa do aspirador pelo id',
  { id: z.number().int(), name: z.string() },
  ({ id, name }) => service.vacuumRenameRoom(id, name)
);

tool(
  'vacuum_use_map',
  'Ativa um mapa permanente pelo id (o aspirador precisa estar na base)',
  { id: z.number().describe('map_id, vem de vacuum_maps') },
  ({ id }) => service.vacuumSetMap(id)
);

tool(
  'vacuum_delete_map',
  'Apaga um mapa permanente pelo id (não pode ser o mapa ativo)',
  { id: z.number().describe('map_id, vem de vacuum_maps') },
  ({ id }) => service.vacuumDeleteMap(id)
);

tool('vacuum_room_configs', 'Configuração por cômodo lida via get-room-configs (versão 2 do room_attrs)', {}, () => service.vacuumRoomConfigs());

tool(
  'vacuum_room_set',
  'Altera config de um cômodo do mapa: fan_level (sucção 1-4), water_level (água 0-3), clean_times (1-2), mop_mode (0-2), on (bool). Regrava a tabela inteira — seguro.',
  {
    id: z.number().int().describe('room_id'),
    fan_level: z.number().int().min(1).max(4).optional(),
    water_level: z.number().int().min(0).max(3).optional(),
    clean_times: z.number().int().min(1).max(2).optional(),
    mop_mode: z.number().int().min(0).max(2).optional(),
    on: z.boolean().optional(),
  },
  ({ id, ...patch }) => service.vacuumSetRoomConfig(id, patch)
);

tool(
  'vacuum_zone_clean',
  'Inicia limpeza por zona retangular em coordenadas do mapa (mm): rects [[x1,y1,x2,y2],...]',
  { rects: z.array(z.array(z.number()).length(4)) },
  ({ rects }) => service.vacuumZoneClean(rects)
);

tool(
  'vacuum_split_room',
  'Divide um cômodo do mapa em dois ao longo de uma linha [x1,y1,x2,y2] (coordenadas em mm)',
  { id: z.number().int().describe('room_id'), line: z.array(z.number()).length(4) },
  ({ id, line }) => service.vacuumSplitRoom(id, line)
);

tool(
  'vacuum_merge_rooms',
  'Funde 2+ cômodos do mapa num só (lista de room_ids)',
  { ids: z.array(z.number().int()).min(2) },
  ({ ids }) => service.vacuumMergeRooms(ids)
);

tool(
  'vacuum_rename_map',
  'Renomeia um mapa permanente do aspirador pelo id',
  { id: z.number().int().describe('map_id, vem de vacuum_maps'), name: z.string() },
  ({ id, name }) => service.vacuumSetMapName(id, name)
);

tool(
  'vacuum_save_map',
  'Persiste as edições de mapa do runtime no arquivo permanente (robô parado; o plugin pausa/interrompe antes). out==0 = gravado',
  {},
  () => service.vacuumSaveMap()
);

tool('vacuum_schedules', 'Lista os agendamentos de limpeza (order-clean) do aspirador', {}, () => service.vacuumSchedules());

tool(
  'vacuum_schedule_add',
  'Cria um agendamento de limpeza. schedule é o objeto order-clean (ex.: {enable:true, time:"09:00", repeat:[...], clean_mode:...})',
  { schedule: z.record(z.unknown()) },
  ({ schedule }) => service.vacuumAddSchedule(schedule)
);

tool(
  'vacuum_schedule_edit',
  'Altera um agendamento existente (enviar o objeto completo com o id)',
  { schedule: z.record(z.unknown()) },
  ({ schedule }) => service.vacuumEditSchedule(schedule)
);

tool(
  'vacuum_schedule_delete',
  'Apaga um agendamento pelo id',
  { id: z.number() },
  ({ id }) => service.vacuumDelSchedule(id)
);

tool('vacuum_dnd', 'Lê a configuração de não perturbe (switch e janela de tempo)', {}, () => service.vacuumDnd());

tool(
  'vacuum_dnd_set',
  'Liga/desliga o modo não perturbe',
  { on: z.boolean() },
  ({ on }) => service.vacuumSetDnd(on)
);

tool(
  'vacuum_consumable_reset',
  'Reinicia a vida útil de um consumível: mainBrush | sideBrush | filter | mopPad',
  { which: z.enum(['mainBrush', 'sideBrush', 'filter', 'mopPad']) },
  ({ which }) => service.vacuumResetConsumable(which)
);

tool(
  'vacuum_remote',
  'Controle remoto manual: sem dir entra em modo remote; dir = up|down|left|right|stop|exit',
  { dir: z.enum(['up', 'down', 'left', 'right', 'stop', 'exit']).optional() },
  ({ dir }) => (dir ? service.vacuumRemoteDrive(dir) : service.vacuumRemoteEnter())
);

tool('vacuum_system', 'Info de sistema do aspirador via get-system-info', {}, () => service.vacuumSystemInfo());

tool('vacuum_history', 'Histórico de limpezas do aspirador (clean-record)', {}, () => service.vacuumHistory());

tool('vacuum_voices', 'Lista os pacotes de voz disponíveis (15 idiomas, incl. Português Brasil) e o status atual de voz/download', {}, async () => ({
  voices: service.vacuumVoices(),
  status: await service.vacuumVoiceStatus(),
}));

tool(
  'vacuum_voice_set',
  'Baixa e aplica um pacote de voz pelo código (ex.: BR_PT, EN, ES, DE). download-voice com [nome,url,md5]',
  { code: z.string().describe('código da voz, vem de vacuum_voices') },
  ({ code }) => service.vacuumDownloadVoice(code)
);

// ── Sensor temperatura/umidade BLE (MJ_HT_V1) ──
tool('thermo_read', 'Lê o sensor de temperatura/umidade Xiaomi via BLE (temp °C, umidade %, bateria, sinal). Leva até ~60s — o sensor anuncia em rajadas.', {}, () => service.getThermo());

// ── Info ────────────────────────────────────────
tool('list_commands', 'Lista comandos disponíveis de TV e Ar', {}, () => {
  const tv = catalog.tv.commands.map((c) => `tv: ${c.id} (${c.label})`).join('\n');
  const ac = catalog.ac.modes.map((m) => `ac modo: ${m.id} (${m.label})`).join('\n');
  return `${tv}\n${ac}\n\ntemp: ${catalog.ac.tempMin}-${catalog.ac.tempMax}°C`;
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
