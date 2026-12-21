// GET  /api/state  → Jira data + shared board state (+ access list for the owner). Needs a session.
// PUT  /api/state  → save board state. Owner only.
const { kv, session, viewer, recordVisit, readVisitors, loadData, fail, ok } = require('./_lib');

const MAX_BYTES = 512 * 1024;

module.exports = async (req, res) => {
  const me = session(req) || (req.method === 'GET' ? viewer(req, res) : null);
  if (!me) return fail(res, 401, 'Chưa đăng nhập.');
  try {
    if (req.method === 'GET') {
      await recordVisit(me, 'view', req);
      const state = JSON.parse((await kv('GET', 'state')) || '{}');
      const out = { me: { name: me.name, role: me.role }, data: await loadData(), state };
      if (me.role === 'owner') out.access = await readVisitors();
      return ok(res, out);
    }
    if (req.method === 'PUT') {
      if (me.role !== 'owner') return fail(res, 403, 'Chỉ chủ dashboard mới sửa được.');
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const s = body.state;
      if (!s || typeof s !== 'object' || Array.isArray(s)) return fail(res, 400, 'state không hợp lệ.');
      const json = JSON.stringify({ g: s.g || {}, w: s.w || {}, savedAt: Date.now() });
      if (json.length > MAX_BYTES) return fail(res, 413, 'Dữ liệu quá lớn.');
      await kv('SET', 'state', json);
      return ok(res, { ok: true, savedAt: Date.now() });
    }
    return fail(res, 405, 'GET / PUT only');
  } catch (e) {
    return fail(res, 500, e.message);
  }
};
