# Análise do APK Positivo Casa Inteligente 6.2.0 — como o app cria um controle DIY

APK: `com.positivo.casainteligente` 6.2.0 (fev/2024), 267 MB, 50+ arquivos classes*.dex.
Método: `strings` + androguard (sem Java/jadx). SDK interno: ThingClips (Tuya renomeado)
`com.thingclips.sdk.optimus.infrared.*`, ponte Flutter em
`com/positivo/sdk_smarthouse/tuya/Infrared$Companion` (o app é Flutter; o
`addInfraredStudy` chega do Dart como JSON `infraredStudyBean`).

## Conclusão principal (o que estava errado antes)

A criação de um remoto DIY **NÃO usa `tuya.m.infrared.learn.save`**.
`learn.save` serve só para gravar/atualizar **UM botão** num remoto que já
existe (ver seção 3). Por isso todas as 40+ variações testadas davam
`REMOTE_API_PARAM_ALL_INPUT_LOSS`: ação errada e nome de parâmetro errado.

A criação usa outra ação, que nunca foi testada:

## 1. Criar o remoto DIY — ação e versão

- **Ação:** `thing.m.infrared.data.bind`
- **Versão:** `1.0`
- **Onde:** `classes7.dex`, `Lcom/thingclips/sdk/optimus/infrared/a;::a(Ljava/lang/String; Ljava/lang/String; Ljava/lang/String; Ljava/lang/String; Lcom/thingclips/smart/android/network/Business$ResultListener;)V`
- **Chamado por:** `Lcom/thingclips/sdk/optimus/infrared/c;::addInfraredStudy(Lcom/thingclips/smart/optimus/infrared/bean/AddInfraredStudyBean; ...)`
- **Observação sobre o prefixo:** o SDK novo usa `thing.m.*`; o cliente
  `positivo-client.js` usa `tuya.m.*` e o servidor aceita esse prefixo nas
  outras ações (learn.get, keydata.get, dp.publish). Testar primeiro
  `tuya.m.infrared.data.bind`; se der `API_OR_API_VERSION_WRONG`, usar
  `thing.m.infrared.data.bind`.

## 2. postData exato da criação

```json
{
  "gwId": "<gateway meshId, ou devId do gateway se não houver meshId>",
  "vender": "3",
  "productId": "<ver nota abaixo>",
  "irDataJSON": "<string JSON — ver abaixo>"
}
```

`irDataJSON` é uma **string** contendo este JSON (chaves do bean
`AddInfraredStudyBean`, `classes31.dex`):

```json
{
  "brandId": 0,
  "brandName": "",
  "cityId": 0,
  "devName": "fujitsu quarto - copia",
  "devTypeId": 999,
  "productId": "<mesmo productId do postData>",
  "remoteId": 1797045893,
  "remoteName": "fujitsu quarto - copia",
  "spId": 0,
  "type": 1,
  "rid": 1797045893,
  "keys": [
    {"id": 16055846, "fid": 1, "pulse": "<compressPulse hex>", "fname": "auto 21 ", "fkey": "1634999386169"},
    "... um objeto por botão ..."
  ]
}
```

Regras de montagem (lidas no bytecode de `c.addInfraredStudy`):
- O bean é serializado (fastjson) com todos os campos; depois o código
  **remove** `keyCodeList` e `devId` do JSON.
- `type`: se o bean tiver 0, o código força para **1**.
- `rid` = `remoteId` (long). `remoteId` = **timestamp atual em segundos**
  (no fluxo SP o código faz `System.currentTimeMillis()/1000`; o DIY 18
  criado no app confirma: `remoteId` 1797045893 = segundos da criação).
- `keys` = lista convertida por `e.a(List)`: cada
  `InfraredStudyCodeBean` vira `{"id": pulseId, "fid": keyId,
  "pulse": compressPulse, "fname": keyName, "fkey": key}` — ver seção 3.
  Os valores vêm da resposta do `learn.get` de cada botão:
  `id` = `InfraredLearnedBean.id`, `fid` = `keyId`,
  `pulse` = `compressPulse` (hex), `fname` = `keyName`,
  `fkey` = `key` (string com timestamp).
- `gwId`: o código busca o DeviceBean do gateway pelo `devId` do bean e
  usa `getMeshId()` se não vazio, senão o próprio `devId`.
- `devTypeId` **999** = DIY (o registro do remoto criado confirma:
  `devTypeId 999, devTypeName "DIY", brandId 0, brandName "", exts {"study":1}`).
- `devName`: mesmo nome do remoto (o app usa o nome digitado).

### Nota sobre `productId` (único campo incerto)
O valor `X54enXVZyZCvH0Ar` (produto virtual do remoto DIY, visto na
listagem de sub-devices) **não aparece em nenhuma string do APK**
(nem nos .dex, nem no libapp.so do Flutter). Logo ele não é fixo no app:
ou é o `productId` do gateway enviado no bind, ou é atribuído pelo
servidor ao criar o sub-device. Candidatos para testar, nesta ordem:
1. `lwpag3bu0faaowlj` (productId do Smart Controle Universal / gateway)
2. `X54enXVZyZCvH0Ar` (produto virtual DIY visto nos remotos existentes)

## 3. `learn.save` — para que serve de verdade

- **Ação:** `thing.m.infrared.learn.save`, versão `1.0`
- **Onde:** `classes7.dex`,
  `Lcom/thingclips/sdk/optimus/infrared/e;::updateStudyPulseInfo(InfraredStudyCodeBean, IResultCallback)`
- **postData:**
  - `gwId` = meshId do gateway
  - `learningKeyJSON` = string JSON com **um só botão**:
    `{"id": pulseId, "fid": keyId, "pulse": compressPulse, "fname": keyName, "fkey": key}`
    (montado pelo helper `e.a(InfraredStudyCodeBean)`, via fastjson
    JSONObject, ordem de inserção: id, fid, pulse, fname, fkey)
  - `subDevId` = devId do remoto (o `this.a` do controller do device)
  - `vender` = `"3"`
- Isso é o que o app chama quando o usuário **adiciona um botão a um
  remoto DIY que já existe**. Consequência prática: mesmo que o bind com
  111 botões falhe, dá para criar o remoto com 1 botão via `data.bind` e
  depois adicionar os outros 110 um a um via `learn.save` + `learningKeyJSON`.

## 4. Fluxo completo do app (para referência)

1. `startStudy`: publica DP 201 `{"control": "study"}` no gateway
   (entra em modo de aprendizado).
2. Usuário aperta o botão no controle físico; o gateway aprende o pulso.
3. `getStudyInfraredInfo` = `thing.m.infrared.learn.get` v1.0
   (`vender=3, gwId, devId=gwId, subDevId=remoteDevId`) → lista
   `InfraredLearnedBean` (id, keyId, key, keyName, compressPulse, ...).
4. `addInfraredStudy` = `thing.m.infrared.data.bind` v1.0 (seção 2).
5. `exitStudy`: publica DP 201 `{"control": "study_exit"}`.
6. Excluir um botão: `thing.m.infrared.learn.delete` v1.0
   (`devId, vender=3, learningId=<id do botão>`).

Outras ações infrared no SDK (classes7.dex):
`thing.m.infrared.keydata.get`, `thing.m.infrared.record.get`,
`thing.m.infrared.remoteid.get` (v2.0), `thing.m.infrared.brand.get`,
`thing.m.infrared.devtype.get`, `thing.m.infrared.gateway.get`,
`thing.m.infrared.sp.get`, `thing.m.infrared.sp.remote.get`,
`thing.m.infrared.sp.iptv.remote.get`, `thing.m.infrared.sp.iptv.brand.get`.

## 5. Confiança

- **Alta (certeza):** ação `data.bind` v1.0, nomes `gwId/vender/irDataJSON/productId`,
  conteúdo do `irDataJSON` (brandId, devTypeId 999, type 1, rid, keys com
  id/fid/pulse/fname/fkey), e o formato do `learningKeyJSON` do `learn.save`.
  Tudo lido diretamente do bytecode desmontado do SDK.
- **Média:** valor do `productId` no bind (dois candidatos, testar) e
  `devName` = nome do remoto (inferido do fluxo; o registro do remoto
  criado não distingue devName de remoteName).
- **Não verificado por teste ao vivo:** esta análise é estática; o teste
  real contra `a1.tuyaus.com` ainda precisa ser feito.
