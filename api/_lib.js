// Shared helpers: Redis (Upstash REST) storage, signed-cookie sessions, access log.
const crypto = require('crypto');

const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const ON_VERCEL = !!process.env.VERCEL;
const SECRET = process.env.SESSION_SECRET || (ON_VERCEL ? '' : 'dev-only-secret');
const COOKIE = 'qpdash';
const SESSION_DAYS = 30;

// ---- storage: Upstash Redis REST, or an in-memory map for local dev only
const mem = global.__qpMem || (global.__qpMem = { kv: new Map(), h: new Map(), l: new Map(), z: new Map() });
function memCmd([c, k, ...a]) {
  switch (c.toUpperCase()) {
    case 'GET': return mem.kv.get(k) ?? null;
    case 'SET': mem.kv.set(k, a[0]); return 'OK';
    case 'HGET': return (mem.h.get(k) || new Map()).get(a[0]) ?? null;
    case 'HSET': { const m = mem.h.get(k) || new Map(); m.set(a[0], a[1]); mem.h.set(k, m); return 1; }
    case 'HGETALL': return [...(mem.h.get(k) || new Map())].flat();
    case 'LPUSH': { const l = mem.l.get(k) || []; l.unshift(a[0]); mem.l.set(k, l); return l.length; }
    case 'LTRIM': { const l = mem.l.get(k) || []; mem.l.set(k, l.slice(+a[0], +a[1] + 1)); return 'OK'; }
    case 'LRANGE': { const l = mem.l.get(k) || []; return l.slice(+a[0], +a[1] < 0 ? l.length + +a[1] + 1 : +a[1] + 1); }
    case 'HDEL': { const m = mem.h.get(k); return m && m.delete(a[0]) ? 1 : 0; }
    case 'DEL': return [mem.kv, mem.h, mem.l, mem.z].reduce((n, m) => n + (m.delete(k) ? 1 : 0), 0);
    case 'ZADD': { const z = (mem.z.get(k) || []).filter(e => e.m !== a[1]); z.push({ s: +a[0], m: a[1] }); z.sort((x, y) => x.s - y.s); mem.z.set(k, z); return 1; }
    case 'ZREVRANGE': return [...(mem.z.get(k) || [])].reverse().slice(+a[0], +a[1] + 1).map(e => e.m);
    case 'ZREMRANGEBYSCORE': { const lo = a[0] === '-inf' ? -Infinity : +a[0], hi = +a[1]; const z = mem.z.get(k) || []; const keep = z.filter(e => e.s < lo || e.s > hi); mem.z.set(k, keep); return z.length - keep.length; }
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
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Other';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Other browser';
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
  return { name: 'Guest ' + id.slice(0, 4), role: 'viewer', vid: id };
}
function setSession(res, who) {
  const exp = Date.now() + SESSION_DAYS * 864e5;
  const secure = ON_VERCEL ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${sign({ ...who, exp })}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`);
}
function clearSession(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${ON_VERCEL ? '; Secure' : ''}`);
}

// ---- presence: who has the dashboard open right now. Hash "online" holds current sessions;
// finished sessions move to the sorted set "visits" (score = end time), kept for 30 days.
const ONLINE_MS = 75e3;          // tabs ping every 30 s → online if seen in the last 75 s
const SESSION_GAP = 5 * 60e3;    // back within 5 min (reload, tab switch) = the same visit
const LEAVE_GRACE = 60e3;        // a closed tab is logged after 1 min unless it comes back (reload)
const LOG_DAYS = 30;
const logSession = r => kv('ZADD', 'visits', r.last, JSON.stringify({ t: r.since, end: r.last, name: r.name, role: r.role, device: r.device, place: r.place }));
async function touch(who, req, leave) {
  const now = Date.now();
  const prev = JSON.parse((await kv('HGET', 'online', who.name)) || 'null');
  if (leave && !prev) return;
  const same = prev && now - prev.last <= SESSION_GAP;
  if (prev && !same) await logSession(prev);            // an old session nobody swept yet
  const row = { name: who.name, role: who.role, since: same ? prev.since : now, last: now, gone: !!leave,
    device: req ? device(req.headers['user-agent']) : prev?.device || '', place: (req && place(req)) || prev?.place || '' };
  await kv('HSET', 'online', who.name, JSON.stringify(row));
}
async function sweep() {
  const now = Date.now(), flat = (await kv('HGETALL', 'online')) || [], live = [];
  for (let i = 1; i < flat.length; i += 2) {
    const r = JSON.parse(flat[i]);
    if (now - r.last > (r.gone ? LEAVE_GRACE : SESSION_GAP)) { await logSession(r); await kv('HDEL', 'online', r.name); }
    else live.push(r);
  }
  await kv('ZREMRANGEBYSCORE', 'visits', '-inf', now - LOG_DAYS * 864e5);  // auto-delete after 30 days
  return live;
}
async function readAccess() {
  const old = (await kv('LRANGE', 'accesslog', 0, -1)) || [];   // one-time move from the old log format
  if (old.length) {
    for (const s of old) { const e = JSON.parse(s); await kv('ZADD', 'visits', e.t, JSON.stringify({ t: e.t, end: e.t, name: e.name, role: e.role, device: e.device, place: e.place })); }
    await kv('DEL', 'accesslog'); await kv('DEL', 'visitors');
  }
  const now = Date.now(), live = await sweep();
  const online = live.filter(r => !r.gone && now - r.last <= ONLINE_MS).sort((a, b) => a.since - b.since);
  const log = ((await kv('ZREVRANGE', 'visits', 0, 199)) || []).map(s => JSON.parse(s));
  return { now, online, log };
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

module.exports = { kv, safeEq, session, viewer, setSession, clearSession, touch, readAccess, loadData, sleep, fail, ok, SECRET };
