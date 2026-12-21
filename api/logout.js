const { clearSession, ok } = require('./_lib');

module.exports = (req, res) => { clearSession(res); ok(res, { ok: true }); };
