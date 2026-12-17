/* Spark UI Insights - popup. */
(function () {
  'use strict';
  const { h, clear, btn, fmt } = window.UI;
  const app = document.getElementById('app');
  const scoreColor = (s) => (s >= 90 ? 'var(--good)' : s >= 70 ? '#c98a00' : s >= 50 ? 'var(--serious)' : 'var(--critical)');
  let tab = null; let state = { busy: false, error: '', choose: null };

  function looksLikeSpark(url) {
    return /^https?:/.test(url || '') && (/:(4040|4041|4042|18080)\b/.test(url) || /\/(history|proxy\/application_|sparkui|spark-ui|sparkhistory)/i.test(url) || /\/(jobs|stages|executors|environment|SQL)\/?(\?|$)/.test(url));
  }

  async function run(appId, attempt) {
    state = { busy: true, error: '', choose: null }; render();
    const res = await chrome.runtime.sendMessage({ type: 'analyze', tabId: tab.id, appId, attempt });
    if (res && res.ok) { window.close(); return; }
    state = { busy: false, error: res && res.error ? res.error : '', choose: res && res.choose ? res.choose : null };
    render();
  }

  async function render() {
    const { index = [] } = await chrome.storage.local.get('index');
    clear(app);
    app.appendChild(h('div', { class: 'top' }, h('div', { class: 'logo' }, '⚡'), h('div', null, h('h1', null, 'Spark UI Insights'), h('div', { class: 'subtle' }, 'Skew, spill, GC and config checks'))));
    const url = tab && tab.url;
    const spark = looksLikeSpark(url);
    app.appendChild(h('div', { class: 'target' },
      h('div', null, h('b', null, spark ? 'Spark UI detected' : 'Current tab')),
      h('div', { class: 'u' }, url || 'No page'),
      spark ? null : h('div', { class: 'muted mt-8' }, 'Open a Spark driver UI (:4040), History Server (:18080), YARN / EMR proxy or any Spark UI, then click Analyze.')));
    app.appendChild(btn(state.busy ? 'Collecting from the Spark REST API…' : 'Analyze this application', () => run(), { kind: 'primary go', disabled: state.busy || !url || !/^https?:/.test(url) }));
    if (state.error) app.appendChild(h('div', { class: 'msg err' }, h('b', null, 'Could not read the Spark API. '), state.error,
      h('div', { class: 'mt-8 muted' }, 'Tip: open the application\'s Jobs page first. For the History Server, open the application itself rather than the list.')));
    if (state.choose) {
      app.appendChild(h('div', { class: 'section-title' }, `Pick an application (${state.choose.length})`));
      app.appendChild(h('div', { class: 'apps' }, state.choose.map((a) => btn(h('span', null, h('b', null, a.name || a.id), h('div', { class: 'subtle mono' }, `${a.id} · ${a.start ? String(a.start).replace('GMT', ' UTC').replace('T', ' ').slice(0, 20) : ''}${a.completed === false ? ' · running' : ''}`)), () => run(a.id), { sm: true }))));
    }
    if (index.length) {
      app.appendChild(h('div', { class: 'section-title' }, 'Recent analyses'));
      app.appendChild(h('div', { class: 'hist' }, index.slice(0, 6).map((s) => h('div', { class: 'h', title: s.href, onclick: () => chrome.tabs.create({ url: chrome.runtime.getURL('pages/dashboard.html?id=' + encodeURIComponent(s.id)) }) },
        h('span', { class: 'score', style: { background: scoreColor(s.score) } }, s.score),
        h('span', { class: 't' }, h('b', null, s.name), h('span', { class: 'subtle' }, `${fmt.ms(s.duration)} · ${s.findings} findings · ${fmt.ago(s.collectedAt)}`))))));
    }
    app.appendChild(h('div', { class: 'foot' },
      h('a', { onclick: () => chrome.tabs.create({ url: chrome.runtime.getURL('pages/dashboard.html?demo=1') }) }, 'Open demo dashboard'),
      h('span', { class: 'subtle' }, 'Read-only · nothing leaves your browser')));
  }

  chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => { tab = t || null; render(); });
})();
