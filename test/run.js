'use strict';
const { describe, test, run, assert } = require('./harness');
const C = require('../lib/collect');
const A = require('../lib/analyze');
const { demoSnapshot } = require('../lib/demo');

/** A fake Spark REST server built from the demo snapshot. */
function fakeFetch(snap, base, opts = {}) {
  const calls = [];
  const app = snap.app; const id = app.id; const at = app.attempts[0].attemptId;
  const routes = {
    [`${base}/applications`]: opts.apps || [app],
    [`${base}/applications/${id}`]: app,
    [`${base}/applications/${id}/${at}/jobs`]: snap.jobs,
    [`${base}/applications/${id}/${at}/stages`]: snap.stages,
    [`${base}/applications/${id}/${at}/allexecutors`]: snap.executors,
    [`${base}/applications/${id}/${at}/environment`]: snap.environment,
    [`${base}/applications/${id}/${at}/sql`]: []
  };
  Object.entries(snap.summaries).forEach(([k, v]) => { const [sid, att] = k.split('.'); routes[`${base}/applications/${id}/${at}/stages/${sid}/${att}/taskSummary`] = v; });
  const f = async (url) => {
    calls.push(url);
    const key = url.split('?')[0];
    if (!(key in routes)) return { ok: false, status: 404, statusText: 'Not Found', text: async () => 'nope' };
    return { ok: true, status: 200, text: async () => JSON.stringify(routes[key]) };
  };
  f.calls = calls;
  return f;
}

describe('collector', () => {
  test('resolves API roots for History Server, driver, YARN proxy and prefixed UIs', () => {
    assert.deepStrictEqual(C.resolveApi('http://hs:18080/history/application_1_0042/1/jobs/'), { apiRoot: 'http://hs:18080/api/v1', appId: 'application_1_0042', attempt: '1', kind: 'history' });
    assert.strictEqual(C.resolveApi('http://hs:18080/history/app-2026/stages/stage/?id=3').attempt, '');
    assert.strictEqual(C.resolveApi('http://driver:4040/jobs/').apiRoot, 'http://driver:4040/api/v1');
    assert.strictEqual(C.resolveApi('http://driver:4040/').kind, 'driver');
    const y = C.resolveApi('http://rm:8088/proxy/application_1765_0007/stages/');
    assert.deepStrictEqual([y.apiRoot, y.yarnApp], ['http://rm:8088/proxy/application_1765_0007/api/v1', 'application_1765_0007']);
    assert.strictEqual(C.resolveApi('https://gw.example.com/sparkui/abc/executors/').apiRoot, 'https://gw.example.com/sparkui/abc/api/v1');
  });
  test('parses Spark REST timestamps', () => {
    assert.strictEqual(C.sparkTime('2026-12-17T01:00:00.000GMT'), Date.UTC(2026, 11, 17, 1));
    assert.strictEqual(C.sparkTime(''), null);
    assert.strictEqual(C.sparkTime(5), 5);
  });
  test('collects a full snapshot from a History Server URL', async () => {
    const snap = demoSnapshot(); const base = 'http://hs:18080/api/v1';
    const f = fakeFetch(snap, base);
    const r = await C.collect({ href: `http://hs:18080/history/${snap.app.id}/1/jobs/`, fetch: f });
    assert.ok(r.ok, r.error);
    assert.strictEqual(r.snapshot.stages.length, snap.stages.length);
    assert.strictEqual(r.snapshot.executors.length, 21);
    assert.ok(Object.keys(r.snapshot.summaries).length >= 8);
    assert.ok(f.calls.some((u) => u.includes('taskSummary?quantiles=0.0,0.25,0.5,0.75,1.0')));
  });
  test('asks the user to pick when the driver lists several apps', async () => {
    const snap = demoSnapshot(); const base = 'http://hs:18080/api/v1';
    const r = await C.collect({ href: 'http://hs:18080/', fetch: fakeFetch(snap, base, { apps: [snap.app, { id: 'other', name: 'x', attempts: [{}] }] }) });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.choose.length, 2);
    const r2 = await C.collect({ href: 'http://hs:18080/', appId: snap.app.id, fetch: fakeFetch(snap, base) });
    assert.ok(r2.ok);
  });
  test('reports a clear error when there is no Spark API', async () => {
    const r = await C.collect({ href: 'http://example.com/jobs/', fetch: async () => ({ ok: false, status: 404, statusText: 'Not Found', text: async () => '' }) });
    assert.strictEqual(r.ok, false);
    assert.match(r.error, /404/);
  });
});

describe('analysis', () => {
  const R = A.analyze(demoSnapshot());
  const codes = R.findings.map((f) => f.code);
  test('totals', () => {
    assert.strictEqual(R.app.name, 'sales_etl_daily');
    assert.strictEqual(R.totals.executors, 20);
    assert.strictEqual(R.totals.cores, 80);
    assert.strictEqual(R.totals.stagesSkipped, 1);
    assert.strictEqual(R.totals.executorsLost, 2);
    assert.ok(R.totals.spillDisk > 16 * 1024 ** 3);
  });
  test('finds skew with byte evidence', () => {
    const f = R.findings.find((x) => x.code === 'SI001');
    assert.ok(f && f.stage === '4.0' && f.severity === 'serious');
    assert.match(f.detail, /biggest task reads/);
  });
  test('finds spill, GC, small files, low parallelism, lost executors and config problems', () => {
    ['SI002', 'SI003', 'SI004', 'SI005', 'SI006', 'SI007', 'SI008', 'SI009', 'SI010'].forEach((c) => assert.ok(codes.includes(c), c));
    assert.match(R.findings.find((x) => x.code === 'SI007').fix, /memoryOverhead/);
    assert.match(R.findings.find((x) => x.code === 'SI004').title, /Small files/);
    assert.ok(R.score < 50);
  });
  test('a healthy app scores 100', () => {
    const s = demoSnapshot();
    s.stages = s.stages.filter((x) => x.stageId === 8); s.summaries = {}; s.executors = s.executors.map((e) => Object.assign({}, e, { totalGCTime: 0, removeReason: undefined, isActive: true, failedTasks: 0, removeTime: undefined }));
    s.stages[0].numFailedTasks = 0;
    s.environment.sparkProperties = [['spark.sql.adaptive.enabled', 'true']];
    s.app.attempts[0].duration = 5 * 60000;
    const r = A.analyze(s);
    assert.deepStrictEqual(r.findings.map((f) => f.code), []);
    assert.strictEqual(r.score, 100);
  });
  test('failed stages are critical', () => {
    const s = demoSnapshot(); s.stages[4].status = 'FAILED'; s.stages[4].failureReason = 'Job aborted due to stage failure: FetchFailed\nmore';
    const f = A.analyze(s).findings.find((x) => x.code === 'SI006');
    assert.strictEqual(f.severity, 'critical');
    assert.match(f.detail, /FetchFailed/);
  });
  test('helpers', () => {
    assert.strictEqual(A.parseSize('12g'), 12 * 1024 ** 3);
    assert.strictEqual(A.parseSize('512m'), 512 * 1024 ** 2);
    assert.strictEqual(A.parseSize('nope'), null);
    assert.strictEqual(A.dur(125000), '2m 5s');
    const e = A.suggestExecutors({ nodeCores: 16, nodeMemGb: 128, nodes: 10 });
    assert.deepStrictEqual([e.executorsPerNode, e.executors, e.cores, e.memoryGb], [3, 29, 5, 38]);
  });
});

run();
