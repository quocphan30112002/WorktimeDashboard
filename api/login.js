const { safeEq, setSession, recordVisit, sleep, fail, ok, SECRET } = require('./_lib');

const OWNER = process.env.OWNER_PASSWORD;
const OWNER_NAME = process.env.OWNER_NAME || 'Quoc Phan';

module.exports = async (req, res) => {
  if (req.method !== 'POST') return fail(res, 405, 'POST only');
  if (!SECRET || !OWNER) return fail(res, 500, 'Server chưa cấu hình OWNER_PASSWORD / SESSION_SECRET.');
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const password = String(body.password || '');

  if (!password || !safeEq(password, OWNER)) { await sleep(800); return fail(res, 401, 'Sai mật khẩu.'); }

  const who = { name: OWNER_NAME, role: 'owner' };
  setSession(res, who);
  try { await recordVisit(who, 'login', req); } catch (e) { return fail(res, 500, e.message); }
  ok(res, { ok: true, me: who });
};
