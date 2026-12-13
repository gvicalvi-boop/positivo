// Cria/atualiza botoes customizados do Fujitsu via learn.save + learningKeyJSON.
// Sem captura fisica: monta o frame longo de 16 bytes, remenda os bits no
// template de um botao existente e injeta direto no remoto.
//   * se o botao destino nao existe -> cria (learningKeyJSON SEM campo id)
//   * se existe -> sobrescreve in-place (com id/fid/fkey da propria chave)
//
// Uso:
//   node metodos/ir-button-maker.js "<remoto>" "<botao>" [opcoes]
//   remoto aceita lista separada por virgula: "sala,quarto,livia"
//
// Opcoes (campos nao informados mantem o valor do botao --base, padrao "sleep"):
//   --temp 20          temperatura (16-30)
//   --mode cool        auto|cool|dry|fan|heat
//   --fan auto         auto|high|med|low|quiet
//   --swing 1          0-3
//   --power 1          1 liga / 0 so ajusta
//   --sleep 540        off-timer modo sleep, em minutos (0=desliga)
//   --off 540          off-timer modo normal, em minutos
//   --on 120           on-timer, em minutos
//   --sensor 0|1       sensor de presenca (byte 14 bit 0); sem flag = mantem do base
//   --base "sleep"     botao que serve de template de pulse (default: sleep)
//   --dry-run          so mostra o frame, nao salva
//
// Ex.: node metodos/ir-button-maker.js "sala,quarto,livia" "sleep 20" --temp 20 --sleep 540 --power 1

const { getSession, api, findRemote } = require('../lib/positivo-client');
const { decodePulse, pulseToBytes, fujitsuLongFrame, fujitsuParseLong, patchPulseBits, FUJITSU_MODES, FUJITSU_FANS } = require('../lib/ir-pulse');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv) {
  const opts = { power: 1 };
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const k = argv[i].slice(2);
      if (k === 'dry-run') { opts.dryRun = true; continue; }
      opts[k] = argv[++i];
    } else pos.push(argv[i]);
  }
  return { pos, opts };
}

(async () => {
  const { pos, opts } = parseArgs(process.argv.slice(2));
  const [remotesArg, buttonName] = pos;
  if (!remotesArg || !buttonName) {
    console.log('uso: node metodos/ir-button-maker.js "<remoto[,...]>" "<botao>" [--temp 20] [--mode cool] [--fan auto] [--swing 1] [--power 1] [--sleep 540] [--off 540] [--on 120] [--sensor 0|1] [--base sleep] [--dry-run]');
    process.exit(1);
  }
  const baseName = opts.base || 'sleep';
  const sid = await getSession({ quiet: true });

  for (const name of remotesArg.split(',')) {
    const { gateway, remote } = await findRemote(sid, name.trim());
    const gw = gateway.deviceId;
    const keys = await api('tuya.m.infrared.learn.get', { devId: gw, gwId: gw, subDevId: remote.devId, vender: '3' }, sid);

    // template: botao base com frame longo
    let tmpl = keys.find(k => (k.keyName || '').trim().toLowerCase() === baseName.toLowerCase());
    if (!tmpl) tmpl = keys.find(k => { const b = pulseToBytes(decodePulse(k.compressPulse)); return b.length === 16 && b[0] === 0x14 && b[1] === 0x63; });
    if (!tmpl) { console.log(name.trim(), ': nenhum botao com frame Fujitsu longo pra servir de template'); continue; }

    const dur = decodePulse(tmpl.compressPulse);
    const base = fujitsuParseLong(pulseToBytes(dur));
    const fields = {
      power: opts.power !== undefined ? +opts.power : base.power,
      temp: opts.temp !== undefined ? +opts.temp : base.temp,
      mode: opts.mode !== undefined ? FUJITSU_MODES[opts.mode] : base.mode,
      fan: opts.fan !== undefined ? FUJITSU_FANS[opts.fan] : base.fan,
      swing: opts.swing !== undefined ? +opts.swing : base.swing,
      b14: base.b14,
      timerType: base.timerType, offMin: base.offEn ? base.offMin : 0, onMin: base.onEn ? base.onMin : 0,
    };
    if (opts.sleep !== undefined) { fields.timerType = 1; fields.offMin = +opts.sleep; fields.onMin = 0; }
    if (opts.off !== undefined) { fields.timerType = 2; fields.offMin = +opts.off; }
    if (opts.on !== undefined) { fields.onMin = +opts.on; }
    if (opts.sensor !== undefined) fields.b14 = (base.b14 & ~1) | (+opts.sensor ? 1 : 0);
    if (fields.mode === undefined) { console.log('modo invalido:', opts.mode, '(auto|cool|dry|fan|heat)'); process.exit(1); }
    if (fields.fan === undefined) { console.log('fan invalido:', opts.fan, '(auto|high|med|low|quiet)'); process.exit(1); }

    const frame = fujitsuLongFrame(fields);
    const newDur = patchPulseBits(dur, frame);
    const out = Buffer.alloc(newDur.length * 2);
    newDur.forEach((d, i) => out.writeUInt16LE(d, i * 2));
    const hex = out.toString('hex');
    const p = fujitsuParseLong(frame);
    console.log(`${name.trim()} | frame: ${frame.map(b => b.toString(16).padStart(2, '0')).join(' ')}`);
    console.log(`   power=${p.power} mode=${p.mode} temp=${p.temp}C fan=${p.fan} swing=${p.swing} timerType=${p.timerType} off=${p.offEn ? p.offMin + 'min' : 'off'} on=${p.onEn ? p.onMin + 'min' : 'off'}`);
    if (opts.dryRun) continue;

    const existing = keys.find(k => (k.keyName || '').trim().toLowerCase() === buttonName.toLowerCase());
    const obj = existing
      ? { id: existing.id, fid: existing.keyId, pulse: hex, fname: buttonName, fkey: existing.key }
      : { fid: Math.max(...keys.map(k => k.keyId || 0)) + 1, pulse: hex, fname: buttonName, fkey: String(Date.now()) };
    let ok = false;
    for (const action of ['tuya.m.infrared.learn.save', 'thing.m.infrared.learn.save']) {
      try {
        await api(action, { gwId: gw, learningKeyJSON: JSON.stringify(obj), subDevId: remote.devId, vender: '3' }, sid, { v: '1.0' });
        ok = true; break;
      } catch (e) { console.log('   ', action, '->', e.message.slice(0, 70)); }
    }
    console.log('   ', ok ? (existing ? 'sobrescrito' : 'criado') + ` como "${buttonName}"` : 'FALHOU');
    await sleep(400);
  }
})().catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
