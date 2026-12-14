import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { canonicalPath, publicPageURL } from '../source/public-seo.mjs';
import { normalizePublicSEO } from './normalize-public-seo.mjs';

const root = path.resolve(import.meta.dirname, '..');
const source = path.join(root, 'site');
const output = path.join(root, '_site');
const publicURL = new URL(process.env.PAGES_URL || 'https://idfcjapan.github.io/');
if (!publicURL.pathname.endsWith('/')) throw new Error('PAGES_URL must end in a slash.');
const previousOrigin = 'https://idfc-japan-myanmar.hannaowo.chatgpt.site';
const base = publicURL.pathname;
// The 編集 link opens the GitHub-based editor published with the site (site/edit/).
const oldEditorURL = `${previousOrigin}/edit/`;
const editorURL = `${base}edit/`;
const stylesVersion = createHash('sha256')
  .update(await readFile(path.join(source, 'assets/css/site.css')))
  .update(await readFile(path.join(source, 'assets/css/design.css')))
  .digest('hex').slice(0, 12);
const scriptVersion = createHash('sha256').update(await readFile(path.join(source, 'assets/js/site.js'))).update(await readFile(path.join(source, 'assets/js/analytics.js'))).digest('hex').slice(0, 12);

export function rewriteURL(value) {
  if (value === '/edit/' || value === '/edit' || value === '/en/edit/' || value === oldEditorURL) return editorURL;
  if (value.startsWith(previousOrigin + '/')) return publicURL.href + value.slice(previousOrigin.length + 1);
  if (value.startsWith('/') && !value.startsWith('//')) return base + value.slice(1);
  return value;
}

async function files(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(entry => entry.isDirectory()
    ? files(path.join(directory, entry.name)) : path.join(directory, entry.name)));
  return nested.flat();
}

if (path.dirname(output) !== root || path.basename(output) !== '_site') throw new Error('Unexpected build directory.');
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(source, output, { recursive: true });
const all = await files(output);
// Google ownership proofs must retain their exact downloaded bytes. Recognize
// only root-level proof filenames and validate before bypassing page processing.
const verificationFiles = new Set();
for (const file of all) {
  const name = path.basename(file);
  if (path.dirname(file) !== output || !/^google[a-f0-9]+\.html$/.test(name)) continue;
  const expected = Buffer.from('google-site-verification: ' + name, 'utf8');
  if (!(await readFile(file)).equals(expected)) throw new Error(`Invalid Google ownership verification file: ${name}`);
  verificationFiles.add(file);
}
// The member editor (site/edit/) is a tool page, not part of the publication:
// it has no site menu or search metadata, and must not be indexed.
// The not-found page (404.html, which also forwards old /idfc-website/ links) is
// treated the same way.
const isEditor = file => path.relative(output, file).split(path.sep)[0] === 'edit' || path.relative(output, file) === '404.html';
let pages = 0;
for (const file of all) {
  if (verificationFiles.has(file)) continue;
  if (!/\.(html|css|xml|txt|svg)$/i.test(file)) continue;
  let text = await readFile(file, 'utf8');
  if (file.endsWith('.html') && !isEditor(file)) {
    pages++;
    // Public-only safeguards: preserve legacy content while removing stale application entry points.
    const englishPage = /<html\b[^>]*lang="en"/.test(text);
    text = text.replaceAll('idfc-japan@gmail.com', 'idfc.japan@gmail.com');
    text = text.replaceAll('http://idfc-jp-2016.hatenablog.com/', 'https://idfc-jp-2016.hatenablog.com/');
    text = text.replace(/<a\b[^>]*\bhref=(['"])(?:https:\/\/forms\.gle\/(?:SRxGT22Tott3Y9v87|6EAP3XeBWQZ8tiyz7|XKHXjX2MzppzTZjS7)|https:\/\/docs\.google\.com\/forms\/d\/(?:1-uepLLfc2CjPv0WPFAuNxpP7V40vQja1hSH07GPopuE|1ybd0fchM4g3i2D4Tn-YYtp-I-AMVkc9tW4n7DI_4VzM|1NO5C1sSvB8er2WVeo_nJeMGHP5KtlIJ_IBsRJyxGSAY)\/edit)(?:\?[^'"]*)?\1[^>]*>[\s\S]*?<\/a>/gi,
      () => '<span class="closed-application">' + (englishPage ? 'Applications closed' : '募集終了') + '</span>');
    text = text.replace(/<head>/i, '<head><meta name="referrer" content="strict-origin-when-cross-origin"><meta http-equiv="Content-Security-Policy" content="object-src \'none\'; base-uri \'self\'; form-action \'none\'">');

    // Select the scripted layout before the first stylesheet can paint. The
    // deferred bundle wires menus after the static page has loaded.
    text = text.replace(/<head>/i, '<head><script>document.documentElement.classList.add("js")</script>');
    // Include the third advisor's individual message page in the shared menu.
    const advisorMenu = /(<ul\b[^>]*id="nav-4"[^>]*>)([\s\S]*?)(<\/ul>)/;
    if (!advisorMenu.test(text)) throw new Error(`Missing advisor menu: ${file}`);
    const english = /<html\b[^>]*lang="en"/.test(text);
    const advisorHref = (english ? '/en' : '') + '/' + encodeURIComponent('アドバイザー') + '/' + encodeURIComponent('ナンミャケーカイン-特別研究員') + '/';
    const advisorLabel = english ? 'Nan Mya Khaing, Research Fellow' : 'ナンミャケーカイン 特別研究員';
    const currentAdvisor = file.includes('ナンミャケーカイン-特別研究員');
    text = text.replace(advisorMenu, (whole, opening, items, closing) =>
      items.includes(encodeURIComponent('ナンミャケーカイン-特別研究員')) ? whole
        : opening + items + `<li class="${currentAdvisor ? 'is-current' : ''}"><a href="${advisorHref}"${currentAdvisor ? ' aria-current="page"' : ''}>${advisorLabel}</a></li>` + closing);
    text = text.replace(/\b(href|src|poster|action|data-src|data-original|data-url|content)=(['"])(.*?)\2/gs,
      (_, attribute, quote, value) => `${attribute}=${quote}${rewriteURL(value)}${quote}`);
    text = text.replace(/\bsrcset=(['"])(.*?)\1/gs, (_, quote, value) => {
      if (value.includes('data:')) return `srcset=${quote}${value}${quote}`;
      return `srcset=${quote}${value.split(',').map(item => item.replace(/^(\s*)(\S+)/, (_, space, url) => space + rewriteURL(url))).join(',')}${quote}`;
    });
    text = text.replace(/href=(['"])([^'"]*\/assets\/css\/(?:site|design)\.css)(?:\?[^'"]*)?\1/g,
      (_, quote, url) => `href=${quote}${url}?v=${stylesVersion}${quote}`);
    text = text.replace(/src=(['"])([^'"]*\/assets\/js\/site\.js)(?:\?[^'"]*)?\1/g,
      (_, quote, url) => `src=${quote}${url}?v=${scriptVersion}${quote}`);
  }
  // Translation metadata also contains the old canonical URLs.
  text = text.replaceAll(previousOrigin + '/', publicURL.href);
  text = text.replace(/url\((['"]?)(\/(?!\/)[^)'"\s]+)\1\)/g,
    (_, quote, url) => `url(${quote}${rewriteURL(url)}${quote})`);
  if (!file.endsWith('.html')) text = text.replaceAll(previousOrigin + '/', publicURL.href);
  if (file.endsWith('.html') && isEditor(file)) {
    text = text.replace(/\b(href|src)=(['"])(.*?)\2/gs, (_, attribute, quote, value) => `${attribute}=${quote}${rewriteURL(value)}${quote}`);
  }
  if (file.endsWith('.html') && !isEditor(file)) {
    // Compatibility pages share one publication; consolidate only search metadata.
    const route = '/' + path.relative(output, file).split(path.sep).join('/').replace(/index\.html$/, '');
    const canonical = publicPageURL(route, publicURL.href);
    text = text.replace(/<link\b[^>]*rel="canonical"[^>]*>/g, tag => tag.replace(/href="[^"]*"/, `href="${canonical}"`));
    text = text.replace(/<meta\b[^>]*property="og:url"[^>]*>/g, tag => tag.replace(/content="[^"]*"/, `content="${canonical}"`));
    text = text.replace(/<link\b[^>]*rel="alternate"[^>]*hreflang="[^"]*"[^>]*>/g, tag => tag.replace(/href="([^"]*)"/, (_, value) => {
      const target = new URL(value);
      return `href="${publicPageURL('/' + target.pathname.slice(base.length), publicURL.href)}"`;
    }));
  }
  if (file.endsWith('sitemap.xml')) {
    text = text.replace(/<url>[\s\S]*?<loc>([^<]+)<\/loc>[\s\S]*?<\/url>/g, (entry, value) => {
      const route = '/' + decodeURIComponent(new URL(value).pathname.slice(base.length));
      return canonicalPath(route) === route ? entry : '';
    });
  }
  await writeFile(file, text);
}
// Keep navigation, sharing and search metadata aligned with the existing
// GitHub Pages publication selected by the owner.
const seo = await normalizePublicSEO(output);
await writeFile(path.join(output, '.nojekyll'), '');

// Check every local page, stylesheet, image and document reference after rebasing.
const missing = new Set();
let references = 0;
for (const file of all.filter(file => file.endsWith('.html') && !verificationFiles.has(file))) {
  const html = await readFile(file, 'utf8');
  const pageURL = new URL(path.relative(output, file).split(path.sep).join('/'), publicURL);
  for (const match of html.matchAll(/\b(?:href|src|poster)=(['"])(.*?)\1/gs)) {
    let url;
    try { url = new URL(match[2].replaceAll('&amp;', '&'), pageURL); } catch { continue; }
    if (url.origin !== publicURL.origin) continue;
    if (!url.pathname.startsWith(base)) throw new Error(`Reference escapes the Pages base path: ${url.href}`);
    references++;
    let local = path.join(output, decodeURIComponent(url.pathname.slice(base.length)));
    try { if ((await stat(local)).isDirectory()) local = path.join(local, 'index.html'); await stat(local); }
    catch { missing.add(url.pathname); }
  }
  if (!isEditor(file) && !html.includes('rel="canonical"')) throw new Error(`Missing canonical URL: ${file}`);
}
if (missing.size) throw new Error(`Missing local targets (${missing.size}):\n${[...missing].join('\n')}`);
console.log(JSON.stringify({ public_url: publicURL.href, pages, checked_references: references, seo }));
