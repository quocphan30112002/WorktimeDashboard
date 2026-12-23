// Local test server (not deployed). Storage falls back to memory when no Redis env is set.
// Usage: OWNER_PASSWORD=x VIEW_PASSWORD=y node dev-server.js [port]
const http = require('http');
const fs = require('fs');
const path = require('path');

const port = +process.argv[2] || 3939;
const routes = { '/api/login': './api/login', '/api/logout': './api/logout', '/api/state': './api/state', '/api/data': './api/data', '/api/ping': './api/ping' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (process.env.DEV_AS && !/qpdash=/.test(req.headers.cookie || '')) { // dev only: DEV_AS=owner | viewer:Name
    const [role, name] = process.env.DEV_AS.split(':');
    const fake = { setHeader: (k, v) => { req.headers.cookie = String(v).split(';')[0]; } };
    require('./api/_lib').setSession(fake, { name: name || 'Quoc Phan', role });
  }
  if (routes[url.pathname]) {
    let raw = '';
    for await (const c of req) raw += c;
    try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = {}; }
    return require(routes[url.pathname])(req, res);
  }
  if (url.pathname === '/__dev' && !process.env.VERCEL) { // dev only: sign in as ?role=owner|viewer&name=… for screenshots
    const role = url.searchParams.get('role') === 'viewer' ? 'viewer' : 'owner';
    require('./api/_lib').setSession(res, { name: url.searchParams.get('name') || 'Quoc Phan', role });
    res.statusCode = 302; res.setHeader('Location', '/'); return res.end();
  }
  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.end(fs.readFileSync(path.join(__dirname, 'index.html')));
  }
  res.statusCode = 404; res.end('not found');
}).listen(port, () => console.log('http://localhost:' + port));
