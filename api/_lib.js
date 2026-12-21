// Shared helpers: Redis (Upstash REST) storage, signed-cookie sessions, access log.
const crypto = require('crypto');

const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const ON_VERCEL = !!process.env.VERCEL;
const SECRET = process.env.SESSION_SECRET || (ON_VERCEL ? '' : 'dev-only-secret');
const COOKIE = 'qpdash';
const SESSION_DAYS = 30;

// ---- storage: Upstash Redis REST, or an in-memory map for local dev only
const mem = global.__qpMem || (global.__qpMem = { kv: new Map(), h: new Map(), l: new Map() });
function memCmd([c, k, ...a]) {
  switch (c.toUpperCase()) {
    case 'GET': return mem.kv.get(k) ?? null;
    case 'SET': mem.kv.set(k, a[0]); return 'OK';
    case 'HGET': return (mem.h.get(k) || new Map()).get(a[0]) ?? null;
    case 'HSET': { const m = mem.h.get(k) || new Map(); m.set(a[0], a[1]); mem.h.set(k, m); return 1; }
    case 'HGETALL': return [...(mem.h.get(k) || new Map())].flat();
    case 'LPUSH': { const l = mem.l.get(k) || []; l.unshift(a[0]); mem.l.set(k, l); return l.length; }
    case 'LTRIM': { const l = mem.l.get(k) || []; mem.l.set(k, l.slice(+a[0], +a[1] + 1)); return 'OK'; }
    case 'LRANGE': return (mem.l.get(k) || []).slice(+a[0], +a[1] + 1);
    default: throw new Error('unsupported ' + c);
  }
}
// Every key gets a prefix so this app can share a Redis database with other apps safely.
const KEY_PREFIX = process.env.KV_PREFIX ?? 'wtd:';
async function kv(cmd, key, ...rest) {
  const args = [cmd, KEY_PREFIX + key, ...rest];
  if (!KV_URL || !KV_TOKEN) {
    if (ON_VERCEL) throw new Error('Storage not configured: connect an Upstash Redis store to this Vercel project.');
    return memCmd(args);
  }
  const r = await fetch(KV_URL, { method: 'POST', headers: { Authorization: 'Bearer ' + KV_TOKEN }, body: JSON.stringify(args) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

// ---- passwords & sessions
const sha = s => crypto.createHash('sha256').update(String(s)).digest();
const safeEq = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
function sign(payload) {
  const b = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return b + '.' + crypto.createHmac('sha256', SECRET).update(b).digest('base64url');
}
function verify(token) {
  if (!token || !SECRET) return null;
  const [b, h] = token.split('.');
  if (!b || !h) return null;
  const e = crypto.createHmac('sha256', SECRET).update(b).digest('base64url');
  if (e.length !== h.length || !crypto.timingSafeEqual(Buffer.from(e), Buffer.from(h))) return null;
  try { const p = JSON.parse(Buffer.from(b, 'base64url').toString()); return p.exp > Date.now() ? p : null; } catch { return null; }
}
function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('='); if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
const session = req => verify(cookies(req)[COOKIE]);

// Viewers need no login: each browser gets a random anonymous id (cookie) so the owner can tell visitors apart.
const VID = 'qpvid';
function device(ua) {
  ua = String(ua || '');
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Khác';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Trình duyệt khác';
  return br + ' / ' + os;
}
function place(req) {
  const h = k => { try { return decodeURIComponent(req.headers[k] || ''); } catch { return ''; } };
  return [h('x-vercel-ip-city'), h('x-vercel-ip-country')].filter(Boolean).join(', ');
}
function viewer(req, res) {
  let id = cookies(req)[VID];
  if (!/^[a-f0-9]{8}$/.test(id || '')) {
    id = crypto.randomBytes(4).toString('hex');
    const prev = res.getHeader('Set-Cookie');
    const c = `${VID}=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${400 * 86400}${ON_VERCEL ? '; Secure' : ''}`;
    res.setHeader('Set-Cookie', prev ? [].concat(prev, c) : c);
  }
  return { name: 'Khách ' + id.slice(0, 4), role: 'viewer', vid: id };
}
function setSession(res, who) {
  const exp = Date.now() + SESSION_DAYS * 864e5;
  const secure = ON_VERCEL ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${sign({ ...who, exp })}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`);
}
function clearSession(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${ON_VERCEL ? '; Secure' : ''}`);
}

// ---- access log: one row per person + a rolling log of the last 200 visits
const VISIT_GAP = 30 * 60e3; // a reload within 30 min is the same visit
async function recordVisit(who, ev, req) {
  const now = Date.now();
  const prev = JSON.parse((await kv('HGET', 'visitors', who.name)) || 'null');
  const newVisit = !prev || ev === 'login' || now - prev.last > VISIT_GAP;
  const row = { name: who.name, role: who.role, first: prev?.first || now, last: now, visits: (prev?.visits || 0) + (newVisit ? 1 : 0),
    device: req ? device(req.headers['user-agent']) : prev?.device, place: (req && place(req)) || prev?.place || '' };
  await kv('HSET', 'visitors', who.name, JSON.stringify(row));
  if (newVisit) {
    await kv('LPUSH', 'accesslog', JSON.stringify({ t: now, name: who.name, role: who.role, ev, device: row.device, place: row.place }));
    await kv('LTRIM', 'accesslog', 0, 199);
  }
}
async function readVisitors() {
  const flat = (await kv('HGETALL', 'visitors')) || [];
  const rows = [];
  for (let i = 1; i < flat.length; i += 2) rows.push(JSON.parse(flat[i]));
  rows.sort((a, b) => b.last - a.last);
  const log = ((await kv('LRANGE', 'accesslog', 0, 49)) || []).map(s => JSON.parse(s));
  return { rows, log };
}

// Jira snapshot: Redis key "data" (pushed by scripts/push-data.js); local dev falls back to data/dash.json
async function loadData() {
  const raw = await kv('GET', 'data');
  if (raw) return JSON.parse(raw);
  if (!ON_VERCEL) { try { return JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'data', 'dash.json'), 'utf8')); } catch {} }
  return null;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
function fail(res, code, msg) { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ error: msg })); }
function ok(res, body) { res.statusCode = 200; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); }

module.exports = { kv, safeEq, session, viewer, setSession, clearSession, recordVisit, readVisitors, loadData, sleep, fail, ok, SECRET };
