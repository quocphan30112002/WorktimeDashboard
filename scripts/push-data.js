// Push the local Jira snapshot (data/dash.json, not committed) to the deployed dashboard.
// Usage: node scripts/push-data.js https://<your-app>.vercel.app
// Token: env DASH_TOKEN, or the first line of the file .dash-token (not committed) — must equal DATA_TOKEN on Vercel.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const base = (process.argv[2] || process.env.DASH_URL || '').replace(/\/+$/, '');
if (!base) { console.error('Missing URL: node scripts/push-data.js https://<app>.vercel.app'); process.exit(1); }
let token = process.env.DASH_TOKEN;
if (!token && fs.existsSync(path.join(root, '.dash-token'))) token = fs.readFileSync(path.join(root, '.dash-token'), 'utf8').split(/\r?\n/)[0].trim();
if (!token) { console.error('Missing token: set DASH_TOKEN or create a .dash-token file'); process.exit(1); }

const body = fs.readFileSync(path.join(root, 'data', 'dash.json'), 'utf8');
JSON.parse(body); // fail early on invalid JSON

fetch(base + '/api/data', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body })
  .then(async r => { const t = await r.text(); console.log(r.status, t); if (!r.ok) process.exit(1); })
  .catch(e => { console.error(e.message); process.exit(1); });
