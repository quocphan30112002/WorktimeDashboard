// POST /api/ping            → heartbeat from an open dashboard tab (every 30 s while visible).
// POST /api/ping?leave=1    → sent with navigator.sendBeacon when the tab closes.
// Returns the data/state version (viewers reload when it changes) and, for the owner, who is online + the access log.
const { kv, session, viewer, touch, readAccess, fail, ok } = require('./_lib');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return fail(res, 405, 'POST only');
  const me = session(req) || viewer(req, res);
  const leave = /[?&]leave=1\b/.test(req.url || '');
  try {
    await touch(me, req, leave);
    if (leave) return ok(res, { ok: true });
    const out = { ver: (await kv('GET', 'ver')) || '0' };
    if (me.role === 'owner') out.access = await readAccess();
    return ok(res, out);
  } catch (e) {
    return fail(res, 500, e.message);
  }
};
