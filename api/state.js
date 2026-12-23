// GET  /api/state  → Jira data + shared board state (+ access list for the owner). Needs a session.
// PUT  /api/state  → save board state. Owner only.
const { kv, session, viewer, touch, readAccess, loadData, fail, ok } = require('./_lib');

const MAX_BYTES = 512 * 1024;

// Viewers must not see "This week's activity": drop the Jira changelog and the board action history.
// Keep only, per ticket, the first move to In progress/Review — the Timeline needs it to draw the automatic bars.
function stripActivity(out) {
  if (out.data) out.data = { ...out.data, activity: [] };
  const w = (out.state && out.state.w) || {};
  const nw = {};
  for (const [wk, v] of Object.entries(w)) {
    const first = {};
    for (const m of (v && v.moves) || []) {
      if (!/→ (In progress|Review)/.test(m.text || '')) continue;
      if (!first[m.key] || new Date(m.t) < new Date(first[m.key].t)) first[m.key] = { t: m.t, key: m.key, text: m.text };
    }
    nw[wk] = { ...v, moves: Object.values(first) };
  }
  out.state = { ...out.state, w: nw };
}

module.exports = async (req, res) => {
  const me = session(req) || (req.method === 'GET' ? viewer(req, res) : null);
  if (!me) return fail(res, 401, 'Not signed in.');
  try {
    if (req.method === 'GET') {
      await touch(me, req);
      const state = JSON.parse((await kv('GET', 'state')) || '{}');
      const data = await loadData();
      const out = { me: { name: me.name, role: me.role }, data, state, ver: (await kv('GET', 'ver')) || '0' };
      if (me.role === 'owner') out.access = await readAccess();
      else stripActivity(out);
      return ok(res, out);
    }
    if (req.method === 'PUT') {
      if (me.role !== 'owner') return fail(res, 403, 'Only the dashboard owner can edit.');
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const s = body.state;
      if (!s || typeof s !== 'object' || Array.isArray(s)) return fail(res, 400, 'Invalid state.');
      const json = JSON.stringify({ g: s.g || {}, w: s.w || {}, savedAt: Date.now() });
      if (json.length > MAX_BYTES) return fail(res, 413, 'Data too large.');
      await kv('SET', 'state', json);
      await kv('SET', 'ver', String(Date.now()));   // viewers' tabs reload when this changes
      return ok(res, { ok: true, savedAt: Date.now() });
    }
    return fail(res, 405, 'GET / PUT only');
  } catch (e) {
    return fail(res, 500, e.message);
  }
};
