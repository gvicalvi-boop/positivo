require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const service = require('../lib/service');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'casa-inteligente-pcuirn' });
});

app.get('/api/devices', async (req, res) => {
  try {
    const devices = await service.getDevices();
    res.json({ success: true, devices });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/commands', (req, res) => {
  res.json({ success: true, ...service.getCatalog() });
});

app.post('/api/tv/send', async (req, res) => {
  try {
    const { command, remote } = req.body;
    if (!command) return res.status(400).json({ success: false, error: 'command obrigatório' });
    const result = await service.sendTv(command, remote || 'TV sala');
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/ac/send', async (req, res) => {
  try {
    const { action, mode, temp, fan, remote } = req.body;
    if (!action) return res.status(400).json({ success: false, error: 'action obrigatório (on|off|set)' });
    const result = await service.sendAc({ action, mode, temp, fan, remote: remote || 'Ar Condicionado sala' });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/remotes', async (req, res) => {
  try {
    const data = await service.getRemotes();
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/remotes/:remote/buttons', async (req, res) => {
  try {
    const data = await service.getButtons(req.params.remote);
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/ir/send', async (req, res) => {
  try {
    const { remote, button } = req.body;
    if (!remote || !button) {
      return res.status(400).json({ success: false, error: 'remote e button são obrigatórios' });
    }
    const result = await service.sendIr(remote, button);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/lock/status', async (req, res) => {
  try {
    const status = await service.getLockStatus();
    res.json({ success: true, ...status });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/lock/unlock', async (req, res) => {
  try {
    const timeoutMs = Math.max(5000, Math.min(Number(req.body?.timeout) * 1000 || 240000, 600000));
    const result = await service.unlockLock(timeoutMs);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/lock/auto-approve', async (req, res) => {
  res.json({ success: true, ...service.getLockAutoApprove() });
});

app.post('/api/lock/auto-approve', async (req, res) => {
  try {
    const { enabled, minutes } = req.body || {};
    res.json({ success: true, ...(await service.setLockAutoApprove(!!enabled, Number(minutes) || 120)) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/lock/members', async (req, res) => {
  try {
    res.json({ success: true, members: await service.getLockMembers() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/lock/passwords', async (req, res) => {
  try {
    const { type, status } = req.query;
    if (type !== undefined && !['once', 'multiple'].includes(type)) {
      return res.status(400).json({ success: false, error: "type: 'once'|'multiple'" });
    }
    const st = status === undefined ? undefined : Number(status);
    if (st !== undefined && !Number.isInteger(st)) {
      return res.status(400).json({ success: false, error: 'status: inteiro 0-3' });
    }
    res.json({ success: true, passwords: await service.getLockPasswords(type, st) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/lock/passwords', async (req, res) => {
  try {
    const { name, type, start, end, mobile, countryCode } = req.body || {};
    if (!name || !start || !end) {
      return res.status(400).json({ success: false, error: 'name, start e end (epoch s) são obrigatórios' });
    }
    const result = await service.createLockPassword({ name, type, start, end, mobile, countryCode });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/lock/passwords/revoke', async (req, res) => {
  try {
    const { pwdId } = req.body || {};
    if (!pwdId) return res.status(400).json({ success: false, error: 'pwdId é obrigatório' });
    const result = await service.revokeLockPassword(pwdId);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/scenes', async (req, res) => {
  try {
    const scenes = await service.getScenes();
    res.json({ success: true, scenes });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/scenes/run', async (req, res) => {
  try {
    const { name } = req.body;
    if (!name) return res.status(400).json({ success: false, error: 'name obrigatório' });
    const scene = await service.runScene(name);
    res.json({ success: true, scene: scene.name, ruleId: scene.ruleId });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/scenes/:ruleId/detail', async (req, res) => {
  try {
    const gid = Number(req.query.gid);
    if (!Number.isFinite(gid)) return res.status(400).json({ success: false, error: 'gid obrigatório na query' });
    res.json({ success: true, scene: await service.getSceneDetail(gid, req.params.ruleId) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/scenes/toggle', async (req, res) => {
  try {
    const { ruleId, enabled } = req.body || {};
    await service.setSceneEnabled(ruleId, !!enabled);
    res.json({ success: true, enabled: !!enabled });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/scenes/rename', async (req, res) => {
  try {
    const { ruleId, gid, name } = req.body || {};
    if (!name) return res.status(400).json({ success: false, error: 'name obrigatório' });
    await service.renameScene(Number(gid), ruleId, name);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/scenes/delete', async (req, res) => {
  try {
    await service.deleteScene(req.body?.ruleId);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/scenes/action/delete', async (req, res) => {
  try {
    const { gid, ruleId, index } = req.body || {};
    const removed = await service.removeSceneAction(Number(gid), ruleId, Number(index));
    res.json({ success: true, removed: removed?.extraProperty?.keyName || removed?.actionExecutor });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/scenes/action/add', async (req, res) => {
  try {
    const { gid, ruleId, ...spec } = req.body || {};
    const action = await service.addSceneAction(Number(gid), ruleId, spec);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/account', async (req, res) => {
  try {
    res.json({ success: true, ...(await service.getAccount()) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/account/home', async (req, res) => {
  try {
    const { gid, name } = req.body || {};
    await service.renameHome(Number(gid), name);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/account/room', async (req, res) => {
  try {
    const { roomId, name } = req.body || {};
    await service.renameRoom(Number(roomId), name);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/account/settings', async (req, res) => {
  try {
    const { tempUnit, timezoneId } = req.body || {};
    if (tempUnit) await service.setTempUnit(Number(tempUnit));
    if (timezoneId) await service.setTimezone(timezoneId);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/smart-devices', async (req, res) => {
  try {
    const devices = await service.getSmartDevices();
    res.json({ success: true, devices });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/smart-devices/:name/status', async (req, res) => {
  try {
    const status = await service.getSmartDeviceStatus(req.params.name);
    res.json({ success: true, ...status });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/vacuum/status', async (req, res) => {
  try {
    res.json({ success: true, ...(await service.getVacuumStatus()) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/vacuum/where', async (req, res) => {
  try {
    res.json({ success: true, ...(await service.getVacuumWhere()) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/vacuum/rooms', async (req, res) => {
  try {
    res.json({ success: true, rooms: await service.getVacuumRooms() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/vacuum/zones', async (req, res) => {
  try {
    res.json({ success: true, ...(await service.getVacuumZones()) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/vacuum/zones', async (req, res) => {
  try {
    const { restricted, walls, rects, lines } = req.body || {};
    const result = (rects !== undefined || lines !== undefined)
      ? await service.vacuumSetZonesSimple(rects ?? null, lines ?? null)
      : await service.vacuumSetZones(
          restricted || { forbidden_regions: [] },
          walls || { restricted_walls: [] }
        );
    res.json({ success: true, result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/vacuum/maps', async (req, res) => {
  try {
    res.json({ success: true, ...(await service.getVacuumMaps()) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/vacuum/maps/use', async (req, res) => {
  try {
    const id = Number(req.body?.id);
    if (!Number.isInteger(id)) return res.status(400).json({ success: false, error: 'id inteiro obrigatório' });
    res.json({ success: true, result: await service.vacuumSetMap(id) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/vacuum/clean-rooms', async (req, res) => {
  try {
    res.json({ success: true, result: await service.vacuumCleanRooms(req.body?.ids) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/vacuum/rooms/rename', async (req, res) => {
  try {
    const { id, name } = req.body || {};
    res.json({ success: true, result: await service.vacuumRenameRoom(Number(id), name) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/vacuum/maps/delete', async (req, res) => {
  try {
    const id = Number(req.body?.id);
    if (!Number.isInteger(id)) return res.status(400).json({ success: false, error: 'id inteiro obrigatório' });
    res.json({ success: true, result: await service.vacuumDeleteMap(id) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/vacuum/room-configs', async (req, res) => {
  try {
    res.json({ success: true, result: await service.vacuumRoomConfigs() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/vacuum/rooms/config', async (req, res) => {
  try {
    const { id, ...patch } = req.body || {};
    res.json({ success: true, result: await service.vacuumSetRoomConfig(Number(id), patch) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/vacuum/zone-clean', async (req, res) => {
  try {
    res.json({ success: true, result: await service.vacuumZoneClean(req.body?.rects) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/vacuum/rooms/split', async (req, res) => {
  try {
    res.json({ success: true, result: await service.vacuumSplitRoom(Number(req.body?.id), req.body?.line) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/vacuum/rooms/merge', async (req, res) => {
  try {
    res.json({ success: true, result: await service.vacuumMergeRooms(req.body?.ids) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/vacuum/maps/rename', async (req, res) => {
  try {
    res.json({ success: true, result: await service.vacuumSetMapName(Number(req.body?.id), req.body?.name) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/vacuum/maps/save', async (req, res) => {
  try {
    res.json({ success: true, result: await service.vacuumSaveMap() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/vacuum/schedules', async (req, res) => {
  try {
    res.json({ success: true, result: await service.vacuumSchedules() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/vacuum/schedules', async (req, res) => {
  try {
    const { op, schedule, id } = req.body || {};
    const result = op === 'add' ? await service.vacuumAddSchedule(schedule)
      : op === 'edit' ? await service.vacuumEditSchedule(schedule)
      : op === 'delete' ? await service.vacuumDelSchedule(id)
      : (() => { throw new Error('op: add|edit|delete') })();
    res.json({ success: true, result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/vacuum/dnd', async (req, res) => {
  try {
    res.json({ success: true, result: await service.vacuumDnd() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/vacuum/dnd', async (req, res) => {
  try {
    res.json({ success: true, result: await service.vacuumSetDnd(req.body?.on) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/vacuum/consumables/reset', async (req, res) => {
  try {
    res.json({ success: true, result: await service.vacuumResetConsumable(req.body?.which) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/vacuum/remote', async (req, res) => {
  try {
    const { dir } = req.body || {};
    res.json({ success: true, result: dir ? await service.vacuumRemoteDrive(dir) : await service.vacuumRemoteEnter() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/vacuum/system', async (req, res) => {
  try {
    res.json({ success: true, result: await service.vacuumSystemInfo() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/vacuum/history', async (req, res) => {
  try {
    res.json({ success: true, result: await service.vacuumHistory() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/vacuum/voices', async (req, res) => {
  try {
    res.json({ success: true, result: { voices: service.vacuumVoices(), status: await service.vacuumVoiceStatus() } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/vacuum/voice', async (req, res) => {
  try {
    res.json({ success: true, result: await service.vacuumDownloadVoice(req.body?.code) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/vacuum/zone-configs', async (req, res) => {
  try {
    res.json({ success: true, result: await service.vacuumZoneConfigs(req.body?.ids) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/vacuum/map', async (req, res) => {
  try {
    res.json({ success: true, ...(await service.getVacuumMap()) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/vacuum/map.png', (req, res) => {
  res.sendFile(service.VACUUM_MAP_PNG, (err) => {
    if (err) res.status(404).json({ success: false, error: 'mapa ainda não gerado — chame GET /api/vacuum/map primeiro' });
  });
});

app.post('/api/vacuum/action', async (req, res) => {
  try {
    const { action, params } = req.body || {};
    res.json({ success: true, result: await service.vacuumAction(action, params) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/vacuum/set', async (req, res) => {
  try {
    const { prop, value } = req.body || {};
    const v = Number(value);
    if (!prop || !Number.isFinite(v)) {
      return res.status(400).json({ success: false, error: 'prop e value numérico obrigatórios' });
    }
    res.json({ success: true, result: await service.vacuumSet(prop, v) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/thermo', async (req, res) => {
  try {
    res.json({ success: true, result: await service.getThermo() });
  } catch (err) {
    const cached = service.getThermoCached();
    if (cached) return res.json({ success: true, result: cached, stale: true, warning: err.message });
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/device/control', async (req, res) => {
  try {
    const { name, ...cmd } = req.body;
    if (!name) return res.status(400).json({ success: false, error: 'name obrigatório' });
    const result = await service.controlDevice(name, cmd);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/local/status', async (req, res) => {
  try {
    const data = await service.getLocalStatus();
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// /api desconhecido -> 404 JSON (sem cair no HTML do SPA)
app.use('/api/', (req, res) => {
  res.status(404).json({ success: false, error: 'rota não encontrada' });
});

const frontendDist = path.join(__dirname, '../frontend/dist');
app.use(express.static(frontendDist));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  res.sendFile(path.join(frontendDist, 'index.html'), (err) => {
    if (err) next();
  });
});

// Erros do body-parser (JSON malformado etc.) respondem JSON, não HTML.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, error: 'JSON inválido no body' });
  }
  res.status(err.status || 500).json({ success: false, error: err.message || 'erro interno' });
});

app.listen(PORT, () => {
  console.log(`\n🏠 Casa Inteligente API → http://localhost:${PORT}`);
  console.log(`   API:  http://localhost:${PORT}/api/devices`);
  console.log(`   UI:   http://localhost:${PORT}\n`);
});
