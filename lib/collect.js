/*
 * Spark UI Insights - collector. Injected into the Spark UI tab (activeTab + scripting) and run
 * there, so every REST call is same-origin and uses the user's existing session / proxy auth.
 * Works with the live driver UI (:4040), the Spark History Server, YARN / EMR proxies and
 * Kubernetes / Livy-style path prefixes. Also loadable in Node for tests.
 */
(function (root) {
  'use strict';
  const TABS = ['jobs', 'stages', 'storage', 'environment', 'executors', 'SQL', 'sql', 'streaming', 'StreamingQuery', 'connect', 'api'];

  /** Work out the REST API root and (if visible) application id + attempt from a Spark UI URL. */
  function resolveApi(href) {
    const u = new URL(href);
    const path = u.pathname.replace(/\/+$/, '');
    let m = /^(.*?)\/history\/([^/]+)(?:\/([^/]+))?/.exec(path);
    if (m) {
      const attempt = m[3] && !TABS.includes(m[3]) ? decodeURIComponent(m[3]) : '';
      return { apiRoot: u.origin + m[1] + '/api/v1', appId: decodeURIComponent(m[2]), attempt, kind: 'history' };
    }
    m = /^(.*?\/proxy\/(application_\d+_\d+))(?:\/|$)/.exec(path);
    if (m) return { apiRoot: u.origin + m[1] + '/api/v1', appId: '', yarnApp: m[2], attempt: '', kind: 'yarn-proxy' };
    const segs = path.split('/');
    const at = segs.findIndex((s, i) => i > 0 && TABS.includes(s));
    const prefix = at > 0 ? segs.slice(0, at).join('/') : path;
    return { apiRoot: u.origin + prefix + '/api/v1', appId: '', attempt: '', kind: u.port === '18080' ? 'history' : 'driver' };
  }

  /** "2026-12-17T01:02:03.456GMT" -> epoch ms. */
  function sparkTime(t) {
    if (t === undefined || t === null || t === '') return null;
    if (typeof t === 'number') return t;
    const v = Date.parse(String(t).replace(/GMT$/, 'Z'));
    return isNaN(v) ? null : v;
  }

  async function getJson(url, fetchImpl) {
    const r = await fetchImpl(url, { credentials: 'include', headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error(`${r.status} ${r.statusText || ''} for ${url}`.trim());
    const text = await r.text();
    try { return JSON.parse(text); } catch (e) { throw new Error(`Not JSON from ${url} (is this a Spark UI page?)`); }
  }

  /**
   * Collect one application. opts: {href, appId?, attempt?, maxSummaries?, fetch?}
   * Returns {ok:true, snapshot} | {ok:false, choose:[apps]} | {ok:false, error}.
   */
  async function collect(opts) {
    const f = opts.fetch || ((...a) => fetch(...a));
    const where = resolveApi(opts.href);
    let appId = opts.appId || where.appId; let attempt = opts.attempt || where.attempt;
    const warnings = [];
    try {
      const apps = await getJson(where.apiRoot + '/applications?limit=200', f).catch((e) => { if (appId) return []; throw e; });
      if (!appId) {
        const list = Array.isArray(apps) ? apps : [];
        const match = where.yarnApp && list.find((a) => a.id === where.yarnApp);
        if (match || list.length === 1) appId = (match || list[0]).id;
        else if (!list.length) return { ok: false, error: 'No applications found at ' + where.apiRoot };
        else return { ok: false, choose: list.slice(0, 60).map((a) => ({ id: a.id, name: a.name, start: (a.attempts && a.attempts[0] && a.attempts[0].startTime) || '', completed: a.attempts && a.attempts[0] ? a.attempts[0].completed : null })), apiRoot: where.apiRoot };
      }
      let base = `${where.apiRoot}/applications/${encodeURIComponent(appId)}`;
      const app = await getJson(base, f);
      if (!attempt && app.attempts && app.attempts.length && app.attempts[0].attemptId) attempt = app.attempts[0].attemptId;
      if (attempt) base += '/' + encodeURIComponent(attempt);
      const opt = (p, def) => getJson(base + p, f).catch((e) => { warnings.push(String(e.message || e)); return def; });
      const [jobs, stages, executors, environment, sql] = await Promise.all([
        opt('/jobs', []), opt('/stages', []), getJson(base + '/allexecutors', f).catch(() => opt('/executors', [])), opt('/environment', null), opt('/sql?details=false&length=500', [])]);
      // task-time quantiles for the heaviest stages (skew detection)
      const heavy = [...stages].filter((s) => s.status !== 'SKIPPED' && s.numTasks > 1).sort((a, b) => (b.executorRunTime || 0) - (a.executorRunTime || 0)).slice(0, opts.maxSummaries || 15);
      const summaries = {};
      await Promise.all(heavy.map(async (s) => {
        try { summaries[s.stageId + '.' + s.attemptId] = await getJson(`${base}/stages/${s.stageId}/${s.attemptId}/taskSummary?quantiles=0.0,0.25,0.5,0.75,1.0`, f); } catch (e) { /* running or evicted */ }
      }));
      return { ok: true, snapshot: { version: 1, collectedAt: Date.now(), source: { href: opts.href, apiRoot: where.apiRoot, kind: where.kind, appId, attempt }, app, jobs, stages, executors, environment, sql, summaries, warnings } };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e), apiRoot: where.apiRoot };
    }
  }

  const api = { resolveApi, sparkTime, collect, TABS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SparkCollect = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
