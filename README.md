# Worktime Dashboard

Personal weekly work dashboard: Jira tickets, a drag-and-drop board, % progress, a Gantt timeline, weekly focus and notes. Anyone with the link can view it read-only, with no login. Only the owner signs in, with OWNER_PASSWORD, to edit. The owner sees who has opened the dashboard (an anonymous visitor id per browser, plus device and approximate city).

- **Frontend:** `index.html`, a single static page.
- **API (Vercel Node functions):** `api/login`, `api/logout`, `api/state` (board state and access list), `api/data` (Jira snapshot upload).
- **Storage:** Upstash Redis, through the Vercel Marketplace integration.
  - `state`: board, progress, timeline, focus and notes.
  - `data`: the Jira snapshot.
  - `visitors` / `accesslog`: who opened the dashboard.
- **Jira data is never committed.** It lives in `data/dash.json` on the owner's machine (gitignored) and is pushed to Redis with `scripts/push-data.js`.

## Vercel setup (once)

1. Import this repo in Vercel, or run `npx vercel` here.
2. **Storage → Upstash (Redis)**: create a store, or reuse an existing one, and connect it to the project. This sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`. Every key this app writes starts with `wtd:` (change it with `KV_PREFIX`), so a database shared with other apps is safe.
3. Set these environment variables under Settings → Environment Variables:

   | Variable | Meaning |
   |---|---|
   | `OWNER_PASSWORD` | the owner's password (full edit rights) |
   | `SESSION_SECRET` | a long random string used to sign login cookies |
   | `DATA_TOKEN` | a long random string used by `scripts/push-data.js` |
   | `OWNER_NAME` | optional; defaults to `Quoc Phan` |

4. Redeploy. Put the `DATA_TOKEN` value in a local file named `.dash-token` (gitignored).
5. Push the Jira snapshot: `node scripts/push-data.js https://<app>.vercel.app`

## Weekly update

Ask Claude Code: "Cập nhật Work Dashboard từ Jira cho tuần này".

Claude rewrites `data/dash.json` from Jira (Atlassian MCP only) and runs `scripts/push-data.js`. Board positions, progress, timeline, focus and notes stay in Redis and are not touched.

## Local run

```
OWNER_PASSWORD=x node dev-server.js 3939
```

Without Redis variables, storage is kept in memory. Optional `DEV_AS=owner` signs you in automatically; this works only in the local dev server.
