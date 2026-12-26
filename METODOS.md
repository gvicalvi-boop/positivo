# Métodos aprendidos — Positivo Casa Inteligente (API não oficial)

Tudo aqui foi descoberto na prática em dez/2026, com o app Positivo 6.2.0 e a
API móvel da Tuya em `https://a1.tuyaus.com/api.json`. Os scripts em `metodos/`
rodam com Node a partir da raiz do projeto (ao lado de `lib/`); precisam da
sessão em `storage/session.json` e de `POSITIVO_EMAIL` / `POSITIVO_PASSWORD`
(qualquer valor serve com a sessão válida — a senha real só é usada se a
sessão expirar). Backups dos botões em `backups/`.

## 1. Criar uma cópia real de um remoto DIY (`data.bind`)

Criar remoto DIY **não** usa `learn.save` (foram 40+ formatos testados, todos
rejeitados com `REMOTE_API_PARAM_ALL_INPUT_LOSS`). O método real, achado no
APK (`c.addInfraredStudy`, `com.thingclips.sdk.optimus.infrared`), é:

- Ação: `tuya.m.infrared.data.bind` v1.0, postData `{gwId, vender:"3", productId, irDataJSON}`
- `irDataJSON` é uma **string** JSON:
  `{"brandId":0,"brandName":"","cityId":0,"devName":"<nome>","devTypeId":999,"productId":"<mesmo>","remoteId":<timestamp em segundos>,"remoteName":"<nome>","spId":0,"type":1,"rid":<mesmo timestamp>,"keys":[{"id":<id do botão>,"fid":<keyId>,"pulse":"<compressPulse hex>","fname":"<keyName>","fkey":"<key>"},...]}`
- `productId` para DIY: `X54enXVZyZCvH0Ar`. `remoteId`/`rid` = timestamp atual em segundos.
- **Nunca reutilize os ids (`id`/`fid`/`fkey`) do remoto original**: a primeira
  cópia reutilizou e o original foi esvaziado (0 botões) e a cópia sumiu.
  Use ids novos (`id = Date.now()+i`, `fid = i+1`, `fkey = timestamp string`).
- Ver `clone-remote.js` (na raiz, branch multi-gateway) e
  `metodos/clone-remote2.js`; `metodos/bind-from-backup.js` não está aqui —
  está na raiz do branch multi-gateway.

## 2. Atualizar um botão num remoto existente (`learn.save`)

- Ação: `tuya.m.infrared.learn.save` v1.0, postData
  `{gwId, learningKeyJSON, subDevId, vender:"3"}`, onde `learningKeyJSON` é
  uma string JSON `{"id":...,"fid":...,"pulse":"<hex>","fname":...,"fkey":...}`.
- **Só atualiza botão existente. Não adiciona botão em remoto vazio**
  (retorna `40002: service exception`). Ver `metodos/restore-original.js`.
- Exceção: **adiciona botão em remoto NÃO vazio** se o `id` seguir o padrão
  sequencial do servidor (máx. existente + 1) — ver seção 9 (Gree).
- Usado para corrigir botões no lugar. Ver `metodos/fix-sensor-remote.js`.

## 3. Quadro Fujitsu (16 bytes) e sensor de presença

- `compressPulse` hex = durações uint16 little-endian em µs, alternando
  mark/space, começando com header mark ~3313 + space ~1637; cada bit = mark
  ~446 + space ~1229 (bit 1) ou ~410 (bit 0), limiar 700. Bits LSB-first por byte.
- Quadro de 16 bytes: byte 9 = modo (0 auto, 1 frio, 2 dry, 3 ventilar,
  4 quente), byte 10 nibble baixo = ventilador (0 auto, 1 quiet, 2 baixo,
  3 médio, 4 alto), **byte 14 bit 0 = sensor de presença** (1 ligado, 0 desligado),
  byte 15 = checksum `(256 - (soma(bytes 7..14) % 256)) % 256`.
- Botões curtos (7 bytes): poderoso `...39`, Desligar `...02` — sem bit de sensor.
- Séries de botões: `af`=auto+quiet, `aq`=auto+**alto**, `am`=auto+baixo,
  `ab`=auto+médio, `F`=frio+auto, `Fq`=frio+alto, `Q`=quente+auto,
  `Mf`=frio+quiet, `Mq`=quente+quiet, `auto`=auto+auto.
- Cuidado: o `dps['7']` base64 dos backups passa por um round-trip BigInt em
  `parseIrButtons` e **perde zeros à esquerda** em alguns pulsos. Para cirurgia
  no quadro ou novo bind, use o `compressPulse` hex fresco do `learn.get`, ou
  o arquivo `backups/fujitsu-quarto-botoes-sensor-off.json` (sem perda).
- Ver `metodos/decode-frame.js`, `check-sensor-remote.js`, `fix-sensor-remote.js`.

## 4. Cenas e automações (`linkage`)

- Listar: `thing.m.linkage.rule.simple.query` com **`gid` na query** (não no
  postData — no postData retorna vazio). Casas: CasaGL gid 34967370 (103 regras).
- Detalhe: `thing.m.linkage.rule.detail.find`, postData `{ruleId}` + `{gid}` na query.
- Salvar/editar: `thing.m.linkage.rule.save` **v5.0**, postData
  `{ruleExpr: <objeto da regra>}` + `{gid, v:'5.0'}` na query. v1.0 dá
  `REMOTE_API_PARAM_ALL_INPUT_LOSS` em qualquer formato. (Achado no APK:
  `SceneBusiness.saveScene` + `SceneAtopUrlConfig.saveScene`.)
- Executar cena: `thing.m.linkage.rule.trigger` v1.0, postData `{ruleId}` + `{gid}` na query.
- Ação IR numa cena: `actionExecutor:"irIssueVii"`, `entityId` = devId do remoto,
  `executorProperty: {"1":"study_key","3":"","7":"<pulso base64>","10":300,"13":3}`,
  `extraProperty: {devTypeId:"999", gwId, keyId, keyName, remoteId, vender:"3"}`,
  `actionDisplayNew: {<keyId>: [<nome do botão>, ""]}`, `pid:"X54enXVZyZCvH0Ar"`.
- **Apagar um remoto apaga as ações IR das cenas que o usavam** (a casca da cena
  fica, sem ação). Antes de apagar um remoto, anote as cenas. Ações de atraso e
  notificação sobrevivem.
- Ver `metodos/list-rules.js`, `rebuild-scene.js`, `rebuild-all.js`,
  `scan-scene-sensor.js`.

## 5. Clean / Filter Clean não funciona por quadro

- Ativar o bit clean (byte 9 bit 3) no quadro de estado não liga a limpeza do
  filtro, com o ar ligado ou desligado (testado 2x). O filtro limpa sozinho a
  cada 40h de uso. O caminho é aprender o botão FILTER CLEAN do controle físico.
- Ver `metodos/send-clean.js`, `send-clean-off.js` (tentativas que não funcionaram).

## 6. Fechadura

- Desbloqueio remoto agora existe no repo: `lib/lock.js` + `metodos/lock-unlock.js`, adicionados pelo Gabriel via Devin em dez/2026 (commit `11838105`).
- Como funciona (engenharia reversa do APK, `SmartLockBasicTuya.java`): a fechadura só destranca quando há um pedido pendente acionado no teclado (DP9 começa a contar). O fluxo espera o pedido (DP9 > 0), confirma com `tuya.m.device.lock.remote.unlock` v2.0 `{devId, open:false, confirm:true}` e confirma a abertura observando a DP18 ir para `open`.
- Pré-requisito (uma vez só): prop `UNLOCK_PHONE_REMOTE=true` — `metodos/lock-unlock.js --enable` (usa `thing.m.device.props.save` + `fetch`). Sem isso a API aceita o unlock, mas a fechadura rejeita (3 bips).
- Uso: `node metodos/lock-unlock.js [--enable] [--status] [--timeout SEG]` (padrão 240s esperando o pedido no teclado). `--status` só mostra o status e sai.
- Status: porta DP18, bateria DP11/DP12, alarme DP8, pedido DP9, unlock via app DP15, trava reversa DP13, anti-lock DP21. Ver `metodos/lock-info.js`, `metodos/lock-schema.js`.
- Histórico: em dez/2026 os testes ao vivo de destravar/travar/criar senha remotamente tinham sido recusados — isso fica como histórico, não como limitação atual do código.
- Bateria estava baixa em dez/2026 — vale checar/trocar.
- Não há no repo trava remota (trancar) nem criação de senha remota — só o destrancar via pedido no teclado.
## 7. Sensor de presença em controle de biblioteca ("Ar Condicionado quarto")

- Controles de biblioteca (ex: "Ar Condicionado quarto", Fujitsu brandId 487 da base da Tuya) não guardam os códigos no `learn.get` (retorna 0 botões — normal); os códigos vivem no `keydata.get`.
- Decodificação do `dps['4']` dos botões de quadro de 16 bytes: vem como `"01%&"` + 36 hex + `"@^"`. Inverta os bits de cada byte do hex para recuperar o quadro Fujitsu de 16 bytes (assinatura `14 63 00 10 10 fe`); valide o checksum (byte 15). Byte 14 bit 0 = sensor (0x20 desligado, 0x21 ligado).
- Resultado em 2026-12-12 ("Ar Condicionado quarto", 175 botões): 174 botões de quadro com sensor DESLIGADO, 0 ligado, 0 checksum inválido. "power off" usa outro formato (comando curto TurnOff, sem bit de sensor).
- Ver `metodos/check-sensor-library.js` (decodifica do backup JSON) e `metodos/inspect-keydata.js` (inspeciona o `keydata.get` bruto).

## 8. Limite diário da API móvel da Tuya

- Em 2026-12-12 o `tuya.m.infrared.keydata.get` bateu `30501: day call limit` — a API móvel tem cota diária por ação. As outras chamadas (`record.get`, listar remotos, mandar comando) continuaram funcionando no mesmo dia.
- Quando bater o limite, **não tente de novo em loop**: decodifique do backup JSON (ver seção 7) e deixe a chamada para o dia seguinte. O limite parece zerar à meia-noite (fuso do servidor desconhecido).

## 9. Gree (frame de 8 bytes) — botão power off e aleta

- Protocolo Gree decodificado (validado contra IRremoteESP8266 `ir_Gree.h` e o checksum Kelvinator, 13/14 botões com checksum válido): frame de **8 bytes**, LSB-first por byte, 3 repetições com gap; byte 0 = modo/power (bit 3)/fan/swing-auto (bit 6); byte 1 = temperatura−16; byte 2 = turbo/luz/power2 (bit 6); byte 4 = swing vertical; byte 7 = checksum no nibble alto (`soma = 10 + nibbles baixos dos bytes 0–3 + nibbles altos dos bytes 4–6`, mod 16). Power off = limpar os dois bits de power (byte 0 bit 3 e byte 2 bit 6).
- `learn.save` **ADICIONA botão num remoto NÃO vazio**, desde que o `id` siga o padrão sequencial do servidor (máx. existente + 1; no caso foi 27773848). Com `id` aleatório (`Date.now()`) falha com `40002` — igual ao caso do remoto vazio. Ver seção 2.
- Tarefas feitas em 2026-12-12 no DIY gree (gateway escritório, devId `eb520195b854d6702curwq`): botão "power off" criado a partir do F22 (frio 22 °C), keyId 22, verificado byte-idêntico ao vivo; "turbo quente" e "q 25" com os bits de swing limpos (SwingAuto e SwingV 1→0), checksum inalterado porque esses bits não entram na soma, verificados relendo o `learn.get`.
- f21 reconstruído em 2026-12-12: tinha captura suspeita (422 durações vs 420, checksum inválido nas 3 repetições — rep0 `49 05 60 50 01 c0 00 80`, temperatura 21 certa mas checksum 8 em vez de 4) e mesmo assim funcionava na prática (Gabriel confirmou que mandava sinal para o ar). Reconstruído copiando o F22 (válido, rep0 `49 06 60 50 01 c0 00 50`) e mudando só a temperatura de 22 para 21 (byte 1 de 6 para 5) em rep0 e rep1, com checksum recalculado (rep0 novo `49 05 60 50 01 c0 00 40`, rep1 novo `49 05 60 70 00 00 00 80`); trailer (rep2) inalterado; resto do frame idêntico ao F22. Atualizado via `learn.save` + `learningKeyJSON` com o id/fid/fkey vivos do f21; verificado ao vivo byte-idêntico ao enviado; conferência independente com o `decode-gree.js`: 45/45 repetições com checksum OK, 0 falhas; funcionamento confirmado fisicamente pelo Gabriel no ar do escritório em 12/12/2026.
- Backups: `backups/gree-botoes-completo.json` (15 botões, estado atual com o f21 reconstruído), `backups/gree-botoes-antes-f21.json` (15 botões, antes da reconstrução do f21), `backups/gree-botoes-antes-mudancas.json` (14 botões, antes das mudanças), `backups/gree-power-off-pulse.hex`, `backups/gree-turbo-quente-sem-aleta-pulse.hex`, `backups/gree-q-25-sem-aleta-pulse.hex`, `backups/gree-f21-pulse.hex` (pulso novo do f21).
- Scripts: `metodos/decode-gree.js` (decodificador standalone: `node decode-gree.js <arquivo.hex|backup.json> [nome-do-botao]` — imprime os 3 frames com modo/power/temperatura/ventilador/turbo/luz/swing e validação do checksum; a rep2 é um trailer fixo `00 00 00 a0 00 00 00 a0` e pulsos com ≠420 durações geram aviso), `metodos/build-gree-pulses.js` (constrói os pulsos corrigidos), `metodos/add-power-off.js`, `metodos/fix-gree-swing.js`, `metodos/dump-raw-gree.js`, `metodos/rebuild-f21.js` (reconstrói o f21 a partir do F22).

### 9a. Remoto "Gree especiais" (Eco Garden, gateway Controle quarto Felipe) — exploração 2026-12-22

- 19 botões decodificados com `decode-gree.js`: todos frio; V1–V5 usam fan grosso 1/2/3 + "fan fino" no byte 6 da rep1 (V1=0x80, V2=0x00, V3=0x20, V4=0x30, V5=0x40); sufixo "f" = aleta fixa (SwingAuto=0); **"V A" é byte-idêntico ao V5** (provável erro de aprendizado — o fan auto real seria `fan=0` no byte0); rep1 do "Turbo F" sai com modo=5 (Econo) aparentemente inofensivo; "Desligar" usa só 2 repetições.
- Mapa completo de bits nunca usados nas capturas (IRremoteESP8266 `ir_Gree.h` + spec reversa YAP em github.com/Rjevski/ha-gree-climate-infrared): sono (B0 b7), timer nativo 30min–24h em BCD (B1 b4-7 + B2 b0-3), Xfan/secagem (B2 b7), swingV posições fixas 2-6 e varreduras 7/9/11 (B4 nibble baixo), swingH (B4 b4-6), displayTemp ambiente/externa (B5 b0-1), iFeel (B5 b2 — e **iFeel é um frame separado** de 2 bytes `{temp,0xA5}` com header 6000/3000, não só o bit), wifi (B5 b6), econo (B7 b2 ou modo 5), °F (B3 b3).
- **SONO REJEITADO no Eco Garden**: frame `c9 06 60 50 01 c0 00 50` (F22 + B0 b7) enviado via `study_key` — o ar nem apitou (frames normais apitam). Nota: o manual do Eco Garden cita "Sono bom" (só frio/quente; sono 1/2/3 no ciclo do controle).
- **VARREDURA COMPLETA — whitelist estrita (2026-12-22)**: 43 mutações single-bit/modo sobre o template F22 **e** 43 sobre o template Desligar (2ª família de frames: rep0 `40 00 20 50 11 20 00 d0`, B4=0x11, B5=0x20, só 2 reps) — **86/86 rejeitadas, zero beeps**, incluindo modos dry/ventilar/auto/quente e todas as funções do protocolo (sono, xfan, ifeel, econo, timer, swingV fixas, swingH, displayTemp, °F, valve, modos 5/6/7). O Eco Garden (frio-only) só aceita frames byte-idênticos aos emitidos pelo controle original — não há função escondida acessível por síntese. Caminho restante: capturar o controle físico (`learn-multi.js`) ou achar o modelo do remoto (etiqueta traseira) e replicar códigos reais do IRDB.
- Objetivo "fan baixo + compressor na rampa máx": **não existe via IR** — compressor é decidido pela firmware (ΔT + proteção anti-freeze que capa a frequência com serpentina <4–7 °C); iFeel-spoof (frame {temp,0xA5} hdr 6000/3000) e turbo+fan-fixo foram ambos rejeitados. Melhor config silenciosa real: frio 16 °C + V1 (botão já existe).
- `sendDps` em sub-dispositivo IR pode retornar `DEVICE_OFFLINE` intermitente — retry resolve.
- Scripts novos: `metodos/gree-lab.js` (laboratório: patcha bits num botão template, recalcula checksum, `--send` dispara, `--save "nome"` cria botão, `--list` mostra presets: sleep/xfan/econo/timer-*/aleta-*/sh-*/display-amb/ifeel/quente/dry/ventilar), `metodos/learn-multi.js` (captura múltiplos apertos em modo aprendizado, decodificando cada frame), `metodos/gree-sweep.js` (varredura cega: togglea 1 bit por envio numerado alto→baixo em rep0+rep1, recalcula checksum, `--template`/`--gap`/`--from`/`--only`/`--dry`).

## 10. Mover dispositivo de ambiente (sala/cômodo)

- Antes: Fujitsu sala (`eba7a286731d0b11f5zkop`) e Smart Controle Universal sala (`46077163500291bda9f9`) estavam **sem ambiente nenhum** na CasaGL (gid 34967370). A "Sala de estar" (id 44658620) já existia, só com as duas luzes (luz sala de estar 1 e 2). Não foi preciso criar ambiente.
- Método certo (formato achado no APK — o `addDevice` do SDK passa por `OooO0Oo.OooO0OO`, `BizParentTypeEnum`: ROOM=4, DEVICE=6):
  - Ação: `thing.m.device.relation.save` v1.0, postData `{bizId: <devId>, bizType: 6, parentId: <roomId>, parentType: 4}`
  - Verificar relendo a árvore de relações: `thing.m.my.group.device.relation.list`.
- Resultado: a Sala de estar ficou com 4 dispositivos (2 luzes + gateway + Fujitsu sala); os outros ambientes não mudaram; nenhuma cena/automação foi tocada (elas referenciam devId, que não muda). O controle DIY aceitou atribuição própria de ambiente, igual aos de biblioteca.
- Armadilhas: `thing.m.device.update` / `tuya.m.device.update` com `{devId, roomId}` retorna `true` mas **não move** (o `roomId` é ignorado por essa ação). `thing.m.auth.room.save` é autorização de ambiente para usuário compartilhado, não atribuição de dispositivo.
- Scripts: `metodos/check-rooms.js` (lista os ambientes da casa), `metodos/check-relation.js` (árvore de relações — qual dispositivo está em qual ambiente), `metodos/move-room3.js` (move um dispositivo para um ambiente e verifica).

## Apagar aparelho/controle (thing.m.device.reset)

- `thing.m.device.reset` v1.0, postData `{devId}` retorna `true` e remove o
  aparelho da conta. Serve para remoto dentro do gateway e para o gateway.
- Ordem: apagar primeiro os remotos de dentro, depois o gateway.
- `thing.m.device.unbind` existe no APK mas é da campainha (doorbell), não
  serve; retorna REMOTE_API_PARAM_ALL_INPUT_LOSS.
- Descoberto em 23/12/2026 apagando controle quarto de baixo e controle
  quarto Livia (jogados fora), após copiar os remotos para o controle Felipe.

## Histórico de execução de cenas (descoberto no APK em 2026-12-24)

A conta registra execuções de cenas/automações e dá para ler pela API do app:
`thing.m.linkage.log.info.query` com postData
`{gid, startTime, endTime, size, lastId: '', lastRecordTime: 0}` e gid também
na query. Retorna `{datas, totalCount}`; cada item tem `ruleName`, `execTime`
(ms), `execResult` (1 sucesso, 0 falha), `sceneType` (1 manual, 2 automação)
e `uid` (sempre o dono da conta — não distingue quem disparou, pois Gabriel e
Luisa usam a mesma conta). Achado no APK 6.2.0: `LogService.getSceneLogInfoAll`
(classes57.dex) → `SceneBusiness` monta os parâmetros acima.
`thing.m.linkage.log.info.dev.query` (mesmos parâmetros + `devId`) existe,
mas retornou vazio para todos os gateways testados: comandos IR avulsos
(botão direto, ex. V5f) NÃO aparecem no histórico, só cenas.
Uso: antes de ligar um ar por cena, consultar a última execução da cena de
ligar/desligar para saber se já foi acionada (por qualquer um dos dois Muses
ou pelo app).

## Estado ligado/desligado dos ares (DPs do remote, verificado em 2026-12-24)

Os remotes de ar-condicionado da biblioteca (não os DIY aprendidos) guardam
na nuvem o estado que o app mostra, nos DPs do sub-dispositivo, lidos via
`listRemotes` (`thing.m.device.sub.list`) no campo `dps`:
- `101`: ligado (true) / desligado (false)
- `102`: modo ("0" = frio)
- `103`: temperatura ajustada (ex. 19, 22, 26)
- `104`: velocidade do ventilador ("0" = auto)
- `105`: swing (false)

Verificado em 2026-12-24: Ar quarto Felipe 101=false, 103=19 (bate com o
desligamento das 12:13 no histórico de cenas); suíte master e quarto
101=true. É o estado que a nuvem registrou do último comando enviado pelo
app/cena/assistente — infravermelho não tem retorno, então comando pelo
controle físico não atualiza, e falha de IR pode deixar o estado mentindo.
Remotes DIY (Gree especiais, fujitsu quarto etc.) não têm esses DPs.

## Sincronizar o painel do app com comandos de botão aprendido (verificado em 2026-12-25)

**Problema:** cenas que disparam `study_key` (botões aprendidos) emitem o IR
mas o painel do remoto de biblioteca no app não atualiza — o painel fica
"desligado" enquanto o ar roda, e qualquer comando de biblioteca depois
"desfaz" o que o botão fez.

**O que NÃO atualiza o painel (tudo testado no Ar quarto Felipe, gateway
legado vfporw):** `dp.publish`/`dp.report` com DPs 101–105 (são só mirror —
o painel lê um store interno `acStatus` do serviço de IR); `study_key` por
publish direto (nem emite no gateway legado); DP201 `ir_send` com pulso
aprendido (`key1:"1"+b64`) ou `compressPulse` customizado (`key1:"0"+...`)
— emite fisicamente mas não atualiza o painel (a nuvem não decodifica o
frame nem lê o nome da tecla); formato objeto `key1:{key,data}` não emite;
`thing.m.device.dp.publish` igual ao `tuya.m`. Não existe endpoint de
escrita de status (`infrared.ac.status.*`, `keydata.save/add/update/del`,
`remote.status` — todos `API_WRONG`). `thing.m.device.action.async.publish`
existe mas exige `actionCode` do Thing Model (send_ir/irIssueVii/dpIssue →
"action code is not exist").

**O que atualiza o painel:** execução de cena `irIssueVii` apontando para o
remoto de biblioteca. Ação de biblioteca criada pelo app neste gateway usa:

```json
executorProperty: {"201":"{\"control\":\"send_ir\",\"head\":\"<exts.99999>\",\"key1\":\"0<compressPulse>\",\"type\":0,\"delay\":300}"}
extraProperty:   {"devTypeId":"5","gwId":"<gw>","key":"M0_T19_S0"|"power_off","keyId":"ir_ac_self_def"|"<key>","remoteId":"10727","vender":"3"}
```

**A descoberta-chave — frame e estado são desacoplados:**

- `key1` aceita `"1"+base64(pulso aprendido cru)` → emite **qualquer frame**
  (botão aprendido inteiro, com swing/quiet — testado: F23 saiu com swing).
- `extraProperty.key` = o nome de tecla de catálogo que define o estado
  exibido (`M{modo}_T{temp}_S{fan}` ou `power_off`/`power_on`).
- Resultado: ação de cena = frame rico emitido + painel correto, **1 frame,
  1 beep, zero perda**. Migrado nas cenas "Ligar ar felipe" (M0_T19_S0),
  "aleta gree" e "Teste de configuração" (power_on — botões de função sem
  temperatura).

**Como construir a ação migrada** (ver `metodos/decode-gree-frame.js`):
pulso aprendido (`learn.get` → `compressPulse` hex = durações uint16 LE;
header ~9000/4400; cada repetição = **67 bits** = bytes0–3 + 3 bits extras +
bytes4–7) → `key1="1"+base64(hex)`. Estado declarado derivado do frame:
byte0 bit0=power / bits1-3=modo / bit6=swing, byte1=temp-16, byte2=fan
(0x20→S0, 0x40→S1, 0x60→S2). Botões de função (byte1=0, ex. Turbo, Led,
aleta) → declarar `power_on` (não inventa temperatura).

**Remoto "tipo ar" customizado (`data.bind`)** — investigação completa:
- `devTypeId:5`+`productId` de AC + `type:1` (study) cria remoto que
  **renderiza interface de ar** e cujos botões aprendidos emitem o pulso
  completo pelo toque no app (com swing!). O painel **casa teclas pelo
  `fname`**: nomes de catálogo botão-estilo (`high speed`, `wind
  direction`) e grid (`power on`, `M0_T19_S0`) funcionam; sem catálogo
  ligado, temperatura/power do painel ficam mortos.
- `type:0` + `rid=<remoteId de catálogo real>` liga ao catálogo: painel
  funciona mas emite **frames do catálogo** (teclas bound ficam invisíveis
  — catálogo sempre vence). Se `rid` casa com remoteId já existente no
  gateway, o bind **edita o remoto existente** (renomeou o "Ar quarto
  Felipe" — revertido re-bindando com o nome certo e `keys:[]`).
- Limites do remoto tipo-ar: Alexa reconhece mas "dispositivo não responde"
  (resolve frame por catálogo, inexistente); `study_key` por publish/cena
  não emite (produto AC não tem a tradução que o produto DIY tem neste
  gateway); estado do painel não reflete toques.
- Conclusão: para cenas, o formato DP201+key acima é a solução; o remoto
  tipo-ar customizado é opção visual de painel mas não sincroniza estado.

**Nota:** em gateways PCUIRN (modelo novo) o caminho de emissão é o publish
sub-device `{1:send_ir,3:head,4:pulse}` — a mesma técnica de
`extraProperty.key` provavelmente vale lá com `executorProperty {1,3,4,10,13}`.

**Apagar um remoto/dispositivo:** `thing.m.device.reset` **v3.0**, postData
`{devId, resetFactory:false}` → remove o sub-device de verdade (achado no
jadx: `IDevModel.removeDevice` → `pqdppqd.bdpdqbp` → constante `pbpdpdp`;
o booleano vem de `qbpppdb.pbpdbqp.pbpdbqp` = `"resetFactory"`).
`thing.m.app.smart.local.device.remove` v1.0 `{deviceId}` existe mas só
tira da lista local — o remoto continua no gateway.
Apagar cena: `thing.m.linkage.rule.remove` v1.0 `{ruleId}` + `{gid}` na query.

## Cena por botão aprendido no gateway redondo (verificado em 2026-12-26)

Para expor um botão aprendido (DIY) como cena — ex.: chamar pela Siri —
no gateway redondo do Felipe (`vfporw46xvu4rvvm`, Controle quarto Felipe),
o formato `study_key` da seção 4 **não emite** (cena executa com sucesso no
histórico, mas o ar não apita). O formato que emite é o mesmo DP201 do
envio direto, roteado pelo **remoto de biblioteca** do mesmo gateway:

- Clonar o bean de uma cena simples existente (detail.find), apagar
  `id`/`gmtCreate`/`gmtModified` para criar, ou editar a cena no lugar.
- Ação única `irIssueVii` (sem `appPushTrigger` se não quiser notificação):
  - `entityId` = devId do remoto de biblioteca (ex.: "Ar quarto Felipe"),
    `entityName` = nome dele, `pid` = productId do gateway
    (`qzktzhehinzsz2je` no Felipe), `deviceIds` = [entityId].
  - `executorProperty: {"201": "<JSON send_ir>"}` onde o JSON é
    `{"control":"send_ir","type":0,"delay":300,"head":"","key1":"1"+pulse64}`.
    O servidor gzipa sozinho ao salvar (volta como `executorProperty.gzip`).
  - `extraProperty: {devTypeId:"5", gwId:<gateway>, key:<nome do botão>,
    keyId:"ir_ac_self_def", remoteId:<remoteId do catálogo, ex. "10727">,
    vender:"3"}`, `actionDisplayNew: {ir_ac_self_def:[<nome>,""]}`.
- **O pulso**: botão aprendido não tem campo `pulse`; o `learn.get` devolve
  `compressPulse` (hex). O `pulse64` é
  `Buffer.from(BigInt('0x'+compressPulse).toString(16).padStart(2,'0'),'hex').toString('base64')`
  — é o que `getIrButtons()` em `lib/positivo-client.js` já entrega como
  `btn.pulse64`. Gravar `key1:"1undefined"` (campo errado) salva e executa
  sem erro, mas não emite nada — foi o erro de 2026-12-26.
- Salvar com `thing.m.linkage.rule.save` v5.0 + `{gid}` na query, reler com
  detail.find e conferir o payload, disparar com `rule.trigger` para testar.
- Criadas assim em 2026-12-26, uma por botão do "Gree especiais", sem
  notificação: cenas **V1f**, **V3f**, **V5f** e **Turbo F** (Casa Do Doutor
  Henrique). V3f confirmada apitando pelo Gabriel no mesmo dia.
