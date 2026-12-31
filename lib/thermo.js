// Sensor de temperatura/umidade Xiaomi Mijia (cleargrass.sensor_ht.dk1, "MJ_HT_V1").
// BLE — lê os advertisements MiBeacon (service 0xFE95) direto, sem gateway/app.
// O device nao fica "online" na nuvem (did blt.*) — a leitura local e o unico canal.
//
// Frame MiBeacon (serviceData fe95):
//   [0-1] frame ctrl | [2-3] productId | [4] frameCnt | [5-10] MAC | [11] capability
//   depois: objetos [objID u16 LE][objLen u8][data...]
// Objetos conhecidos: 0x100D temp+hum (i16*0.1C, u16*0.1%), 0x1004 temp,
//   0x1006 hum, 0x100A bateria (u8 %).
// Frames sem flag de criptografia neste modelo — payload em claro.

const noble = require('@abandonware/noble');

const THERMO_NAME = process.env.THERMO_NAME || 'MJ_HT_V1';
const THERMO_MAC = (process.env.THERMO_MAC || '98a833342d58').toLowerCase();
const MIBEACON_SVC = 'fe95';

// Casa pelo nome OU pelo MAC embutido no payload MiBeacon (bytes 5-10, big-endian).
// O nome so ve no scan-response — frames de dados podem chegar sem localName.
function isThermo(p) {
  const ad = p.advertisement || {};
  if ((ad.localName || '') === THERMO_NAME) return true;
  const sd = (ad.serviceData || []).find((s) => s.uuid === MIBEACON_SVC);
  if (!sd || sd.data.length < 12) return false;
  return sd.data.subarray(5, 11).toString('hex') === THERMO_MAC;
}

const KNOWN_OBJS = { 0x100d: 4, 0x1004: 2, 0x1006: 2, 0x100a: 1 };

// Tenta parsear objetos a partir de `off`; retorna null se nada reconhecido.
function parseObjectsAt(buf, off) {
  const out = {};
  let i = off;
  while (i + 3 <= buf.length) {
    const objId = buf.readUInt16LE(i);
    const len = buf[i + 2];
    const data = buf.subarray(i + 3, i + 3 + len);
    if (data.length < len || !(objId in KNOWN_OBJS)) return null;
    if (objId === 0x100d) { out.temp = data.readInt16LE(0) / 10; out.hum = data.readUInt16LE(2) / 10; }
    else if (objId === 0x1004) out.temp = data.readInt16LE(0) / 10;
    else if (objId === 0x1006) out.hum = data.readUInt16LE(0) / 10;
    else if (objId === 0x100a) out.battery = data[0];
    i += 3 + len;
  }
  return i === buf.length && Object.keys(out).length ? out : null;
}

function parseMibeaconObjects(buf) {
  // header: fctrl(2) pid(2) cnt(1) mac(6) = 11 bytes; alguns frames tem
  // byte extra de capability (offset 12). Tenta os dois.
  return parseObjectsAt(buf, 11) || parseObjectsAt(buf, 12) || {};
}

// Aguarda o BLE ficar poweredOn (resolve imediato se já estiver).
function waitReady() {
  return new Promise((resolve, reject) => {
    if (noble.state === 'poweredOn') return resolve();
    const to = setTimeout(() => reject(new Error('BLE não subiu (state ' + noble.state + ')')), 10000);
    noble.once('stateChange', (s) => {
      clearTimeout(to);
      s === 'poweredOn' ? resolve() : reject(new Error('BLE ' + s));
    });
  });
}

// Leituras concorrentes dividem o mesmo scan — duas chamadas simultâneas
// empilhariam listeners 'discover' no noble.
let activeRead = null;
function readSensor(timeoutMs = 60000) {
  if (!activeRead) {
    activeRead = doReadSensor(timeoutMs).finally(() => { activeRead = null; });
  }
  return activeRead;
}

// Escuta por `timeoutMs` e retorna a melhor leitura do sensor.
// Acumula objetos de frames diferentes (temp num frame, bateria noutro).
async function doReadSensor(timeoutMs = 60000) {
  await waitReady();
  return new Promise((resolve, reject) => {
    const merged = { temp: null, hum: null, battery: null, rssi: null, name: THERMO_NAME };
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      noble.stopScanning();
      noble.removeAllListeners('discover');
      merged.temp != null || merged.hum != null
        ? resolve({ ...merged, at: Date.now() })
        : reject(new Error(`sensor "${THERMO_NAME}" não encontrado em ${timeoutMs / 1000}s`));
    };
    const timer = setTimeout(finish, timeoutMs);
    noble.on('discover', (p) => {
      const ad = p.advertisement || {};
      if (!isThermo(p)) return;
      const sd = (ad.serviceData || []).find((s) => s.uuid === MIBEACON_SVC);
      if (!sd) return;
      const obj = parseMibeaconObjects(sd.data);
      if (obj.temp != null) merged.temp = obj.temp;
      if (obj.hum != null) merged.hum = obj.hum;
      if (obj.battery != null) merged.battery = obj.battery;
      merged.rssi = p.rssi;
      if (merged.temp != null && merged.hum != null) { clearTimeout(timer); finish(); }
    });
    noble.startScanning([], true);
  });
}

module.exports = { readSensor, parseMibeaconObjects, THERMO_NAME };
