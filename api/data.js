// PUT /api/data → replace the Jira snapshot (sent weekly by scripts/push-data.js).
// Auth: "Authorization: Bearer <DATA_TOKEN>" or an owner session.
// The Jira data lives only in Redis, never in the git repository.
const { kv, safeEq, session, fail, ok } = require('./_lib');

const TOKEN = process.env.DATA_TOKEN;
const MAX_BYTES = 1024 * 1024;

module.exports = async (req, res) => {
  if (req.method !== 'PUT') return fail(res, 405, 'PUT only');
  const auth = String(req.headers.authorization || '');
  const byToken = TOKEN && auth.startsWith('Bearer ') && safeEq(auth.slice(7), TOKEN);
  const me = session(req);
  if (!byToken && !(me && me.role === 'owner')) return fail(res, 401, 'Not allowed to update data.');
  try {
    const d = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    if (!d || !Array.isArray(d.issues) || !d.week || !d.week.start) return fail(res, 400, 'Missing issues / week.start.');
    const json = JSON.stringify(d);
    if (json.length > MAX_BYTES) return fail(res, 413, 'Data too large.');
    await kv('SET', 'data', json);
    await kv('SET', 'ver', String(Date.now()));
    return ok(res, { ok: true, issues: d.issues.length, week: d.week.start });
  } catch (e) {
    return fail(res, 500, e.message);
  }
};
