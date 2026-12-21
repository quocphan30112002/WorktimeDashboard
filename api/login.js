const { safeEq, setSession, recordVisit, sleep, fail, ok, SECRET } = require('./_lib');

const OWNER = process.env.OWNER_PASSWORD;
const VIEW = process.env.VIEW_PASSWORD;
const OWNER_NAME = process.env.OWNER_NAME || 'Quoc Phan';

module.exports = async (req, res) => {
  if (req.method !== 'POST') return fail(res, 405, 'POST only');
  if (!SECRET || !OWNER || !VIEW) return fail(res, 500, 'Server chưa cấu hình OWNER_PASSWORD / VIEW_PASSWORD / SESSION_SECRET.');
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const name = String(body.name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  const password = String(body.password || '');

  let role = null;
  if (safeEq(password, OWNER)) role = 'owner';
  else if (safeEq(password, VIEW)) role = 'viewer';
  if (!role) { await sleep(800); return fail(res, 401, 'Sai mật khẩu.'); }
  if (role === 'viewer' && name.length < 2) return fail(res, 400, 'Nhập tên của bạn để vào xem.');

  const who = { name: role === 'owner' ? OWNER_NAME : name, role };
  setSession(res, who);
  try { await recordVisit(who, 'login'); } catch (e) { return fail(res, 500, e.message); }
  ok(res, { ok: true, me: who });
};
