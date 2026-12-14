// IDFC page-view counter on Cloudflare (Workers + D1, free plan).
// Stores only daily per-page totals: no cookies, IP addresses or visitor IDs.
// Uses the same counting rules and page list as the editing service.
// Aggregate totals are for site editors only (GitHub sign-in); public recording is separate.
import { recordPublicView, editorAnalytics } from '../worker/analytics.js';
import pages from '../worker/pages.json' with { type: 'json' };

const privateHeaders = {
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex, nofollow',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

function withHeaders(response, extra = {}) {
  const result = new Response(response.body, response);
  for (const [key, value] of Object.entries({ ...privateHeaders, ...extra })) result.headers.set(key, value);
  return result;
}

const EDITOR = 'https://idfcjapan.github.io/edit/';
const SITE_ORIGIN = 'https://idfcjapan.github.io';
const REPOSITORY = 'https://api.github.com/repos/idfcjapan/idfcjapan.github.io';
const accepted = new Map(); // SHA-256 of an accepted token -> expiry time (ms)
const ACCEPT_FOR = 5 * 60 * 1000;

function editorCors(request) {
  const origin = request.headers.get('Origin');
  const allowed = origin === SITE_ORIGIN || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin || '');
  return allowed ? {
    'access-control-allow-origin': origin, 'vary': 'Origin',
    'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': 'authorization',
    'access-control-max-age': '600',
  } : { 'vary': 'Origin' };
}

// True when the Bearer token belongs to someone who can push to the site repository,
// the same check the editor makes before it lets a member save.
async function isEditor(request) {
  const match = /^Bearer ((?:github_pat_|ghp_|gho_|ghu_)[A-Za-z0-9_]{20,255})$/.exec(request.headers.get('Authorization') || '');
  if (!match) return false;
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(match[1])))].map(b => b.toString(16).padStart(2, '0')).join('');
  const now = Date.now();
  if ((accepted.get(hash) || 0) > now) return true;
  const response = await fetch(REPOSITORY, { headers: {
    accept: 'application/vnd.github+json', authorization: 'Bearer ' + match[1],
    'x-github-api-version': '2022-11-28', 'user-agent': 'idfc-analytics',
  } }).catch(() => null);
  const data = response?.ok ? await response.json().catch(() => ({})) : {};
  if (data.permissions?.push !== true) return false;
  if (accepted.size > 200) accepted.clear();
  accepted.set(hash, now + ACCEPT_FOR);
  return true;
}

const json = (value, status = 200) => withHeaders(new Response(JSON.stringify(value), {
  status, headers: { 'content-type': 'application/json; charset=utf-8' },
}));

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/public/views') {
      if (request.method === 'POST') {
        if (!env.VIEW_LIMITER) return json({ error: 'Rate limiter unavailable' }, 503);
        const key = request.headers.get('CF-Connecting-IP') || 'unknown';
        const { success } = await env.VIEW_LIMITER.limit({ key });
        if (!success) return new Response(null, { status: 429, headers: { 'cache-control': 'no-store', 'retry-after': '60', 'access-control-allow-origin': 'https://idfcjapan.github.io', 'vary': 'Origin' } });
      }
      return recordPublicView(request, env, pages);
    }
    // Members read the totals from the editor (/edit/) with the same GitHub token they
    // use to save pages. The token is checked against GitHub on each new sign-in and
    // never stored; only a short-lived hash of an accepted token is kept in memory.
    if (url.pathname === '/api/pages' || url.pathname === '/api/analytics') {
      const cors = editorCors(request);
      if (request.method === 'OPTIONS') return withHeaders(new Response(null, { status: 204 }), cors);
      if (!(await isEditor(request))) return withHeaders(json({ error: 'ログインの有効期限が切れたか、閲覧数を見る権限がありません。編集画面でもう一度ログインしてください。' }, 401), cors);
      if (request.method !== 'GET' && request.method !== 'HEAD') return withHeaders(json({ error: 'この操作はできません。' }, 405), cors);
      if (url.pathname === '/api/pages') return withHeaders(json({ pages }), cors);
      return withHeaders(await editorAnalytics(request, env, pages, Date.now(), { table: 'combined_page_views_daily' }), cors);
    }
    // The old password dashboard moved into the editor.
    return withHeaders(Response.redirect(EDITOR, 302));
  },
};
