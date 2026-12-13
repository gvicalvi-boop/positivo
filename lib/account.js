// Configs de conta Positivo/Tuya: perfil, unidades, timezone, casas e cômodos.
// Apis descobertas no APK (classes3/7/35.dex):
//   thing.m.user.info.get          perfil (email, uid, timezoneId, tempUnit)
//   thing.m.user.unit.temp.update  {tempUnit: 1=°C, 2=°F}
//   thing.m.user.timezone.update   {timezoneId: "America/Sao_Paulo"}
//   tuya.m.location.list           casas (gid, name, geoName, lat/lon)
//   thing.m.location.update  v2.0  {gid, name, lat?, lon?, geoName?}
//   thing.m.room.list       v3.0   {gid}
//   thing.m.room.update     v1.0   {roomId, name}
//   thing.m.app.smart.privacy.setting  links/versao de privacidade

const { api } = require('./positivo-client');

async function getUserInfo(sid) {
  const u = await api('thing.m.user.info.get', {}, sid);
  return {
    email: u.email,
    username: u.username,
    uid: u.uid,
    mobile: u.mobile || null,
    timezoneId: u.timezoneId,
    tempUnit: u.tempUnit, // 1 = °C, 2 = °F
    nickName: u.nickName || null,
  };
}

const setTempUnit = (sid, tempUnit) =>
  api('thing.m.user.unit.temp.update', { tempUnit }, sid);

const setTimezone = (sid, timezoneId) =>
  api('thing.m.user.timezone.update', { timezoneId }, sid);

async function getHomes(sid) {
  const locs = await api('tuya.m.location.list', {}, sid);
  return locs.map((l) => ({
    gid: l.groupId,
    name: l.name,
    geoName: l.geoName,
    lat: l.lat,
    lon: l.lon,
    ownerId: l.ownerId,
  }));
}

const renameHome = (sid, gid, name, { lat, lon, geoName } = {}) =>
  api('thing.m.location.update', { gid, name, lat, lon, geoName }, sid);

const getRooms = (sid, gid) => api('thing.m.room.list', { gid }, sid, { gid });

const renameRoom = (sid, roomId, name) =>
  api('thing.m.room.update', { roomId, name }, sid);

const getPrivacy = (sid) => api('thing.m.app.smart.privacy.setting', {}, sid);

const getMfa = (sid) => api('thing.m.user.mfa.setting', {}, sid).catch((e) => ({ error: e.message }));

module.exports = {
  getUserInfo,
  setTempUnit,
  setTimezone,
  getHomes,
  renameHome,
  getRooms,
  renameRoom,
  getPrivacy,
  getMfa,
};
