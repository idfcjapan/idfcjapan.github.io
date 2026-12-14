# IDFC page-view counter (Cloudflare)

Public pages on https://idfcjapan.github.io/ send `{path}` to this
Worker (`site/assets/js/analytics.js`). It adds 1 to that page's total for the day
in the D1 database `idfc-analytics`. Nothing else is stored: no cookies, IP
addresses or visitor identifiers (see `/j/privacy/`). It runs on Cloudflare's free
plan in the IDFC account.

- Counting rules and the page list are shared with the editing service
  (`worker/analytics.js`, `worker/pages.json`). Redeploy after adding pages.
- `migrations/0002_legacy_views.sql` keeps counts from the old ChatGPT-hosted
  service in `legacy_page_views_daily`; `combined_page_views_daily` adds both.
  `past-views.sql` is that carried-over data; re-running it is safe.

Deploy (from the repository root, after `npx wrangler login`):

    npx wrangler d1 migrations apply idfc-analytics --remote -c cloudflare-analytics/wrangler.jsonc
    npx wrangler d1 execute idfc-analytics --remote -c cloudflare-analytics/wrangler.jsonc --file cloudflare-analytics/past-views.sql
    npx wrangler deploy -c cloudflare-analytics/wrangler.jsonc

## Member page-view dashboard

https://idfc-analytics.idfc-japan.workers.dev/ shows the editor's「閲覧数の動向」view
(`public/`), reading old and new counts together (`combined_page_views_daily`).
Before deploying the secured version, set a strong unique DASHBOARD_PASSWORD with `npx wrangler secret put DASHBOARD_PASSWORD -c cloudflare-analytics/wrangler.jsonc`. The dashboard and read APIs require HTTP Basic authentication (username: idfc). Without the secret, they fail closed. Public recording remains separate and uses a Cloudflare rate-limit binding (60 requests per minute per connecting IP per location; no IP stored in D1). Do not commit the password. Redeploy the Worker separately from GitHub Pages and check the dashboard and public POST afterward.

`public/analytics.js` is a copy of `site/assets/editor/analytics.js`, and
`public/dashboard.css` holds the analytics rules from `site/assets/editor/editor.css`.
Copy them again if the editor's view changes.
