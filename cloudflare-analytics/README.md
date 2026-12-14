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

## Page views in the editor

Members see page views in the editor (https://idfcjapan.github.io/edit/, header button
「閲覧数」), signed in with the same GitHub token they use to save pages. The editor
(`site/assets/editor/stats.js` + `analytics.js`) sends that token to `/api/pages` and
`/api/analytics`; the Worker asks GitHub whether the token can push to
`idfcjapan/idfcjapan.github.io` and only then returns totals (old and new counts
together, `combined_page_views_daily`). Tokens are never stored: an accepted token's
SHA-256 is remembered in memory for 5 minutes to avoid asking GitHub on every request.
CORS allows only https://idfcjapan.github.io (and localhost for testing).

The Worker's root URL redirects to the editor. There is no separate dashboard password
any more. Public recording stays separate and uses a Cloudflare rate-limit binding
(60 requests per minute per connecting IP per location; no IP stored in D1).

Redeploy the Worker separately from GitHub Pages
(`npx wrangler deploy -c cloudflare-analytics/wrangler.jsonc`, signed in to the IDFC
Cloudflare account) and check the editor's 「閲覧数」 and the public POST afterwards.
