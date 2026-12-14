// IDFC page-view counter on Cloudflare (Workers + D1, free plan).
// Stores only daily per-page totals: no cookies, IP addresses or visitor IDs.
// Uses the same counting rules and page list as the editing service.
// Aggregate totals require authentication; public recording remains separate.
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
    // Fail closed if the deployment secret is missing. Browser Basic Auth also covers dashboard API requests.
    if (!env.DASHBOARD_PASSWORD) return json({ error: 'Dashboard not configured' }, 503);
    const expected = new TextEncoder().encode('idfc:' + env.DASHBOARD_PASSWORD);
    let provided = new Uint8Array();
    try {
      const match = /^Basic ([A-Za-z0-9+/=]+)$/i.exec(request.headers.get('Authorization') || '');
      if (match) provided = Uint8Array.from(atob(match[1]), c => c.charCodeAt(0));
    } catch {}
    const [a, b] = await Promise.all([crypto.subtle.digest('SHA-256', expected), crypto.subtle.digest('SHA-256', provided)]);
    if (!crypto.subtle.timingSafeEqual(a, b)) return withHeaders(new Response('Authentication required', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="IDFC members", charset="UTF-8"' } }));
    if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'この操作はできません。' }, 405);
    if (url.pathname === '/api/pages') return json({ pages });
    if (url.pathname === '/api/analytics') {
      return withHeaders(await editorAnalytics(request, env, pages, Date.now(), { table: 'combined_page_views_daily' }));
    }
    return withHeaders(await env.ASSETS.fetch(request));
  },
};
