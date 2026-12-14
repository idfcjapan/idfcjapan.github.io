// Page views inside the editor. The Cloudflare counter returns totals only to
// people whose GitHub token can save this site, so no separate password is needed.
(() => {
  'use strict';
  const GH = window.IDFCGitHub;
  const WORKER = 'https://idfc-analytics.idfc-japan.workers.dev/api/';
  const $ = id => document.getElementById(id);
  const signedIn = () => !$('editor-view').hidden && !!GH.authToken();
  const request = async (url, options = {}) => {
    let response;
    try {
      response = await fetch(WORKER + url, {...options, cache:'no-store', credentials:'omit', headers:{authorization:'Bearer ' + GH.authToken()}});
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new Error('閲覧数を読み込めませんでした。インターネット接続を確認して、もう一度お試しください。');
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || '閲覧数を読み込めませんでした。');
    return data;
  };
  const view = window.IDFCAnalytics.create({request, isAuthenticated:signedIn});
  let pages = null;
  $('analytics-open').addEventListener('click', async () => {
    if (!signedIn()) return;
    const path = $('page-select').value || '';
    try {
      pages = pages || (await request('pages')).pages;
      view.open({pages, path: path.replace(/^\/en\//, '/')});
    } catch (error) {
      const dialog = $('analytics-dialog');
      if (!dialog.open) dialog.showModal();
      $('analytics-status').textContent = '';
      $('analytics-error-text').textContent = error.message;
      $('analytics-error').hidden = false;
    }
  });
  $('logout').addEventListener('click', () => { pages = null; view.close({clear:true}); });
})();
