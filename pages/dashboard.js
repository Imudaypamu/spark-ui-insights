/* Spark UI Insights - dashboard. */
(function () {
  'use strict';
  const { h, s, clear, btn, hero, kpis, card, empty, table, tabs, findingsList, badge, fmt, toast, copy, bindTip, tipHtml } = window.UI;
  const C = window.Charts;
  const A = window.SparkAnalyze;
  const app = document.getElementById('app');
  const params = new URLSearchParams(location.search);
  const GB = 1024 ** 3;
  let snap = null; let R = null; let tabCtl = null; let focusStage = null; const jobMap = {};

  async function load() {
    if (params.get('demo')) snap = window.SparkDemo.demoSnapshot();
    else {
      let id = params.get('id');
      if (!id) { const { index = [] } = await chrome.storage.local.get('index'); id = index[0] && index[0].id; }
      if (id) { const key = 'snap:' + id; snap = (await chrome.storage.local.get(key))[key] || null; }
    }
    if (!snap) {
      clear(app);
      app.appendChild(hero({ icon: '⚡', title: 'Spark UI Insights', subtitle: 'No analysis yet.' }));
      app.appendChild(h('div', { class: 'mt-16' }, empty('⚡', 'Nothing analysed yet', 'Open a Spark UI or History Server page and click the Spark UI Insights toolbar button.', btn('Open the demo', () => { location.search = '?demo=1'; }, { kind: 'primary' }))));
      return;
    }
    R = A.analyze(snap);
    R.jobs.forEach((j) => j.stageIds.forEach((sid) => { if (!(sid in jobMap)) jobMap[sid] = j.id; }));
    document.title = `${R.app.name} · Spark UI Insights`;
    render();
  }

  const sevStatus = (score) => (score >= 90 ? 'good' : score >= 70 ? 'warning' : score >= 50 ? 'serious' : 'critical');
  const hot = (st) => st.status === 'FAILED' || st.skew >= 4 || st.spillDisk > GB;

  function render() {
    clear(app);
    const a = R.app; const t = R.totals;
    app.appendChild(hero({
      icon: '⚡', title: a.name,
      subtitle: [a.id, a.sparkVersion && 'Spark ' + a.sparkVersion, a.user && 'user ' + a.user, a.master, a.deployMode].filter(Boolean).join(' · '),
      meta: [a.completed ? 'Completed' : 'Running', a.start ? new Date(a.start).toLocaleString() : '', snap.demo ? 'Demo data' : 'Collected ' + fmt.ago(snap.collectedAt)].filter(Boolean),
      actions: [
        snap.source && snap.source.href && !snap.demo ? btn('Open Spark UI', () => chrome.tabs.create({ url: snap.source.href })) : null,
        btn('Copy summary', () => copy(markdownSummary())),
        btn('Export JSON', exportJson)
      ].filter(Boolean)
    }));
    if (snap.demo) app.appendChild(h('div', { class: 'banner' }, '🧪', h('span', null, 'Demo data from a made-up 30-minute YARN job. Click the toolbar button on a real Spark UI to analyse your own application.')));
    if (R.warnings.length) app.appendChild(h('div', { class: 'banner' }, '⚠', h('span', null, 'Some endpoints could not be read: ' + R.warnings.slice(0, 3).join('; '))));
    app.appendChild(kpis([
      { label: 'Health score', value: String(R.score), foot: `${R.findings.length} findings`, status: sevStatus(R.score) },
      { label: 'Duration', value: fmt.ms(a.duration), foot: `${t.jobs} jobs · ${t.stages} stages` },
      { label: 'Tasks', value: fmt.compact(t.tasks), foot: t.tasksFailed ? `${t.tasksFailed} failed attempts` : 'no failures', status: t.tasksFailed ? 'warning' : '' },
      { label: 'Executors', value: String(t.executors), foot: `${t.cores} cores${t.executorsLost ? ` · ${t.executorsLost} lost` : ''}`, status: t.executorsLost ? 'critical' : '' },
      { label: 'Input', value: fmt.bytes(t.input), foot: `output ${fmt.bytes(t.output)}` },
      { label: 'Shuffle', value: fmt.bytes(t.shuffleRead), foot: `write ${fmt.bytes(t.shuffleWrite)}` },
      { label: 'Disk spill', value: fmt.bytes(t.spillDisk), foot: `memory ${fmt.bytes(t.spillMem)}`, status: t.spillDisk > GB ? 'serious' : '' },
      { label: 'GC time', value: fmt.pct(t.gcPct), foot: `core use ${t.utilisation === null ? '–' : fmt.pct(t.utilisation, 0)}`, status: t.gcPct >= 0.1 ? 'warning' : '' }
    ]));
    const wrap = h('div', { class: 'mt-16' }); app.appendChild(wrap);
    tabCtl = tabs(wrap, [
      { id: 'overview', label: 'Overview', count: R.findings.length, render: overview },
      { id: 'stages', label: 'Stages', count: R.stages.length, render: stagesTab },
      { id: 'jobs', label: 'Jobs', count: R.jobs.length, render: jobsTab },
      { id: 'executors', label: 'Executors', count: R.executors.length, render: executorsTab },
      { id: 'config', label: 'Config', render: configTab }
    ], { key: 'sui' });
  }

  // ---------------------------------------------------------------- overview
  function overview(el) {
    const grid = h('div', { class: 'grid' }); el.appendChild(grid);
    const t = R.totals;
    grid.appendChild(card('Health', C.gauge(R.score, { caption: `${R.findings.filter((f) => f.severity === 'critical' || f.severity === 'serious').length} high-impact problems` }), { span: 4 }));
    grid.appendChild(card('Where task time went', C.donut([
      { label: 'CPU', value: t.cpuTime, color: 'var(--s1)' }, { label: 'GC', value: t.gcTime, color: 'var(--s2)' },
      { label: 'I/O, shuffle and waits', value: Math.max(0, t.runTime - t.cpuTime - t.gcTime), color: 'var(--s4)' }], { fmt: fmt.ms, center: fmt.ms(t.runTime), centerLabel: 'task time' }), { span: 4, hint: 'Sum of executor task time' }));
    grid.appendChild(card('Heaviest stages', C.hbars(R.topStages.slice(0, 7).map((st) => ({ label: `Stage ${st.id} · ${st.name.split(' at ')[0]}`, value: st.runTime, status: hot(st) ? 'serious' : undefined, extra: [{ k: 'Tasks', v: fmt.num(st.tasks) }, { k: 'Wall time', v: fmt.ms(st.duration) }], key: st.key })),
      { fmt: fmt.ms, valueLabel: 'Task time', onClick: (d) => openStage(d.key) }), { span: 4, hint: 'Orange = skew, spill or failure' }));
    grid.appendChild(card('Findings', findingsList(R.findings, { onClick: (f) => f.stage && openStage(f.stage), emptyTitle: 'No problems found', emptyText: 'This application looks healthy.' }), { span: 7 }));
    grid.appendChild(card('Recommended settings', recsTable(), { span: 5, hint: 'Based on the findings' }));
    grid.appendChild(card('Stage timeline', C.timeline(R.stages.filter((st) => st.start && st.end).map((st) => ({
      lane: 'Job ' + (st.id in jobMap ? jobMap[st.id] : '?'), start: st.start, end: Math.max(st.end, st.start + 1), label: `Stage ${st.id}: ${st.name}`,
      status: st.status === 'FAILED' ? 'critical' : hot(st) ? 'serious' : undefined, color: hot(st) ? undefined : 'var(--s1)', key: st.key,
      extra: [{ k: 'Tasks', v: fmt.num(st.tasks) }, { k: 'Shuffle read', v: fmt.bytes(st.shuffleRead) }] })), { onClick: (it) => openStage(it.key), labelWidth: 70 }), { span: 12, hint: 'Click a bar for stage detail' }));
  }

  function recs() {
    const p = R.props; const out = [];
    const want = (key, value, why) => { if (String(p[key]) !== String(value) && !out.some((x) => x.key === key)) out.push({ key, now: p[key] === undefined ? 'unset' : p[key], value, why }); };
    R.findings.forEach((f) => {
      if (f.code === 'SI008') want('spark.sql.adaptive.enabled', 'true', 'Runtime coalescing, skew splits and broadcast switching');
      if (f.code === 'SI001') want('spark.sql.adaptive.skewJoin.enabled', 'true', 'Splits skewed shuffle partitions (needs AQE)');
      if (f.code === 'SI009') { const m = /about (\d+)/.exec(f.fix); if (m) want('spark.sql.shuffle.partitions', m[1], 'About 100-200 MB per shuffle partition'); }
      if (f.code === 'SI010') want('spark.sql.autoBroadcastJoinThreshold', '104857600', 'Broadcast tables up to 100 MB instead of shuffling');
      if (f.code === 'SI007' && /memoryOverhead/.test(f.fix)) {
        const cur = A.parseSize(p['spark.executor.memoryOverhead'] || '') || (A.parseSize(p['spark.executor.memory'] || '4g') * 0.1);
        want('spark.executor.memoryOverhead', Math.ceil((cur * 1.5) / GB) + 'g', 'Containers were killed for exceeding memory');
      }
      if (f.code === 'SI011' && p['spark.dynamicAllocation.enabled'] !== 'true') want('spark.dynamicAllocation.enabled', 'true', 'Release idle executors');
      if (f.code === 'SI004' && /Compact|maxPartitionBytes/.test(f.fix)) want('spark.sql.files.maxPartitionBytes', '268435456', 'Pack small files into 256 MB read splits');
    });
    return out;
  }
  function recsTable() {
    const list = recs();
    if (!list.length) return empty('✓', 'No setting changes suggested', '');
    const tbl = h('table', { class: 'recs' }, h('thead', null, h('tr', null, h('th', null, 'Setting'), h('th', null, 'Now'), h('th', null, 'Suggested'))),
      h('tbody', null, list.map((r) => h('tr', { title: r.why }, h('td', { class: 'k' }, r.key, h('div', { class: 'subtle', style: { fontFamily: 'var(--font)' } }, r.why)), h('td', { class: 'mono' }, r.now), h('td', { class: 'mono' }, h('b', null, r.value))))));
    return h('div', null, tbl, h('div', { class: 'row wrap mt-8' },
      btn('Copy as spark-submit', () => copy(list.map((r) => `--conf ${r.key}=${r.value}`).join(' \\\n  ')), { sm: true }),
      btn('Copy as PySpark', () => copy('spark = (SparkSession.builder\n' + list.map((r) => `    .config("${r.key}", "${r.value}")`).join('\n') + '\n    .getOrCreate())'), { sm: true }),
      btn('Copy as JSON', () => copy(JSON.stringify(Object.fromEntries(list.map((r) => [r.key, r.value])), null, 2)), { sm: true })));
  }

  // ---------------------------------------------------------------- stages
  function openStage(key) { focusStage = key; tabCtl.select('stages'); }
  function skewPill(v) {
    if (v === null || v === undefined) return h('span', { class: 'subtle' }, '–');
    return h('span', { class: 'skewpill ' + (v >= 4 ? 'hi' : v >= 2 ? 'mid' : 'lo') }, v.toFixed(1) + '×');
  }
  function stagesTab(el) {
    const detail = h('div');
    const tbl = table(R.stages, [
      { key: 'id', label: 'Stage', num: true, fmt: (v, r) => (r.attempt ? `${v}.${r.attempt}` : String(v)) },
      { key: 'name', label: 'Name', render: (r) => h('span', { class: 'ellipsis', style: { maxWidth: '300px', display: 'inline-block' }, title: r.name }, r.name) },
      { key: 'status', label: 'Status', render: (r) => (r.status === 'FAILED' ? badge('critical', 'Failed') : r.status === 'ACTIVE' ? badge('info', 'Running') : h('span', { class: 'muted' }, 'Complete')) },
      { key: 'tasks', label: 'Tasks', num: true, fmt: (v, r) => fmt.num(v) + (r.failedTasks ? ` (${r.failedTasks}✕)` : '') },
      { key: 'duration', label: 'Wall time', num: true, fmt: fmt.ms },
      { key: 'runTime', label: 'Task time', num: true, fmt: fmt.ms, bar: { color: 'var(--s1)' } },
      { key: 'skew', label: 'Max / median', num: true, sortValue: (r) => r.skew || 0, render: (r) => skewPill(r.skew) },
      { key: 'input', label: 'Input', num: true, fmt: (v) => (v ? fmt.bytes(v) : '–') },
      { key: 'shuffleRead', label: 'Shuffle read', num: true, fmt: (v) => (v ? fmt.bytes(v) : '–') },
      { key: 'shuffleWrite', label: 'Shuffle write', num: true, fmt: (v) => (v ? fmt.bytes(v) : '–') },
      { key: 'spillDisk', label: 'Disk spill', num: true, render: (r) => (r.spillDisk ? h('span', { class: 'flag' }, fmt.bytes(r.spillDisk)) : '–') }
    ], { sort: { key: 'runTime', dir: 'desc' }, onRowClick: (r) => showStage(detail, r), placeholder: 'Filter stages…', pageSize: 50 });
    el.appendChild(h('div', { class: 'grid' }, card('Stages', tbl, { span: 12, flush: true }), h('div', { class: 'span-12' }, detail)));
    const first = R.stages.find((x) => x.key === focusStage) || R.topStages[0];
    if (first) showStage(detail, first);
    if (focusStage) setTimeout(() => detail.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    focusStage = null;
  }

  function showStage(el, st) {
    clear(el);
    const fs = R.findings.filter((f) => f.stage === st.key);
    const body = h('div', { class: 'grid', style: { marginTop: 0 } });
    body.appendChild(h('div', { class: 'span-12 stagehead' }, h('h3', null, `Stage ${st.id}${st.attempt ? '.' + st.attempt : ''}`), h('span', { class: 'mono' }, st.name), skewPill(st.skew)));
    body.appendChild(card('Task duration spread', st.summary ? boxplot([{ label: 'Task time', q: [st.min, st.p25, st.p50, st.p75, st.max], fmt: fmt.ms }]) : empty('∅', 'No task summary', 'Task quantiles are collected for the 15 heaviest stages.'), { span: 6, hint: 'min · 25% · median · 75% · max' }));
    const sm = st.summary || {};
    const rb = sm.shuffleReadMetrics && sm.shuffleReadMetrics.readBytes; const ib = sm.inputMetrics && sm.inputMetrics.bytesRead;
    const rows = [];
    if (rb && rb[4]) rows.push({ label: 'Shuffle read', q: rb, fmt: fmt.bytes });
    if (ib && ib[4]) rows.push({ label: 'Input read', q: ib, fmt: fmt.bytes });
    if (sm.jvmGcTime && sm.jvmGcTime[4]) rows.push({ label: 'GC time', q: sm.jvmGcTime, fmt: fmt.ms });
    body.appendChild(card('Per-task data', rows.length ? boxplot(rows) : empty('∅', 'No per-task byte metrics', ''), { span: 6, hint: 'A max far to the right = skewed data' }));
    body.appendChild(card('Findings for this stage', findingsList(fs, { emptyTitle: 'Nothing flagged', emptyText: 'No skew, spill or partitioning problems in this stage.' }), { span: 12 }));
    el.appendChild(card(null, body, { class: 'mt-16' }));
  }

  function boxplot(rows) {
    const W = 560; const rowH = 46; const H = rows.length * rowH + 10; const lw = 92;
    const svg = s('svg', { class: 'box', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Quantile box plot' });
    rows.forEach((r, i) => {
      const q = r.q.map((v) => +v || 0); const max = Math.max(q[4], 1);
      const x = (v) => lw + (v / max) * (W - lw - 80); const mid = 8 + i * rowH + 16;
      svg.appendChild(s('text', { class: 'lbl', x: 0, y: mid + 4, text: r.label }));
      svg.appendChild(s('line', { class: 'grid', x1: lw, x2: W - 80, y1: mid, y2: mid }));
      svg.appendChild(s('line', { class: 'whisker', x1: x(q[0]), x2: x(q[4]), y1: mid, y2: mid }));
      [q[0], q[4]].forEach((v) => svg.appendChild(s('line', { class: 'whisker', x1: x(v), x2: x(v), y1: mid - 7, y2: mid + 7 })));
      svg.appendChild(s('rect', { class: 'iqr', x: x(q[1]), y: mid - 11, width: Math.max(2, x(q[3]) - x(q[1])), height: 22, rx: 4 }));
      svg.appendChild(s('line', { class: 'med', x1: x(q[2]), x2: x(q[2]), y1: mid - 11, y2: mid + 11 }));
      svg.appendChild(s('text', { class: 'lbl', x: W - 74, y: mid - 2, text: 'max ' + r.fmt(q[4]) }));
      svg.appendChild(s('text', { class: 'lbl', x: W - 74, y: mid + 12, text: 'med ' + r.fmt(q[2]) }));
      const hit = s('rect', { x: lw, y: mid - 16, width: W - lw - 80, height: 32, style: { fill: 'transparent' } });
      bindTip(hit, () => tipHtml(r.label, ['min', '25%', 'median', '75%', 'max'].map((k, j) => ({ k, v: r.fmt(q[j]) })).concat([{ k: 'max ÷ median', v: (q[4] / Math.max(q[2], 1)).toFixed(1) + '×' }])));
      svg.appendChild(hit);
    });
    return svg;
  }

  // ---------------------------------------------------------------- jobs
  function jobsTab(el) {
    const grid = h('div', { class: 'grid' }); el.appendChild(grid);
    grid.appendChild(card('Job timeline', C.timeline(R.jobs.filter((j) => j.start).map((j) => ({ lane: 'Job ' + j.id, start: j.start, end: Math.max(j.end || j.start, j.start + 1), label: j.description || j.name, status: j.status === 'FAILED' ? 'critical' : undefined, color: j.status === 'FAILED' ? undefined : 'var(--s1)' })), { labelWidth: 70 }), { span: 12 }));
    grid.appendChild(card('Jobs', table(R.jobs, [
      { key: 'id', label: 'Job', num: true },
      { key: 'name', label: 'Action', render: (j) => h('span', null, j.description ? h('b', null, j.description + ' ') : null, h('span', { class: 'mono subtle' }, j.name)) },
      { key: 'status', label: 'Status', render: (j) => (j.status === 'FAILED' ? badge('critical', 'Failed') : j.status === 'RUNNING' ? badge('info', 'Running') : badge('good', 'Succeeded')) },
      { key: 'duration', label: 'Duration', num: true, fmt: fmt.ms, bar: { color: 'var(--s1)' } },
      { key: 'stageIds', label: 'Stages', sortValue: (j) => j.stageIds.length, fmt: (v) => v.join(', ') },
      { key: 'tasks', label: 'Tasks', num: true, fmt: (v, j) => fmt.num(v) + (j.failedTasks ? ` (${j.failedTasks}✕)` : '') }
    ], { sort: { key: 'id', dir: 'asc' }, search: false }), { span: 12, flush: true }));
  }

  // ---------------------------------------------------------------- executors
  function executorsTab(el) {
    const grid = h('div', { class: 'grid' }); el.appendChild(grid);
    const lost = R.executors.filter((e) => e.removeReason);
    const bad = (e) => /exceed|memory|killed|oom|lost/i.test(e.removeReason);
    if (lost.length) grid.appendChild(card('Removed executors', h('div', { class: 'list' }, lost.map((e) => h('div', { class: 'list-item finding' }, badge(bad(e) ? 'critical' : 'info', 'Executor ' + e.id),
      h('div', null, h('div', { class: 'title' }, e.host), h('div', { class: 'desc' }, e.removeReason))))), { span: 12 }));
    const ex = [...R.executors].sort((a, b) => (+a.id || 0) - (+b.id || 0));
    grid.appendChild(card('GC share per executor', C.hbars(ex.map((e) => ({ label: 'Executor ' + e.id, value: e.gcPct, status: e.gcPct >= 0.2 ? 'critical' : e.gcPct >= 0.1 ? 'warning' : undefined, color: e.gcPct < 0.1 ? 'var(--s1)' : undefined })), { fmt: (v) => fmt.pct(v), valueLabel: 'GC %', limit: 40 }), { span: 6, hint: 'Above 10% points to memory pressure' }));
    grid.appendChild(card('Task time per executor', C.hbars(ex.map((e) => ({ label: 'Executor ' + e.id + (e.active ? '' : ' (removed)'), value: e.duration, color: e.active ? 'var(--s1)' : 'var(--ink-3)' })), { fmt: fmt.ms, valueLabel: 'Task time', limit: 40 }), { span: 6, hint: 'Uneven bars = uneven work' }));
    grid.appendChild(card('Executors', table(R.executors, [
      { key: 'id', label: 'Id', num: true, sortValue: (e) => +e.id || 0 },
      { key: 'host', label: 'Host', render: (e) => h('span', { class: 'mono' }, e.host) },
      { key: 'active', label: 'State', render: (e) => (e.active ? badge('good', 'Active') : badge(bad(e) ? 'critical' : 'info', 'Removed')) },
      { key: 'cores', label: 'Cores', num: true },
      { key: 'tasks', label: 'Tasks', num: true, fmt: (v, e) => fmt.num(v) + (e.failed ? ` (${e.failed}✕)` : '') },
      { key: 'duration', label: 'Task time', num: true, fmt: fmt.ms, bar: { color: 'var(--s1)' } },
      { key: 'gcPct', label: 'GC', num: true, fmt: (v) => fmt.pct(v) },
      { key: 'input', label: 'Input', num: true, fmt: fmt.bytes },
      { key: 'shuffleRead', label: 'Shuffle read', num: true, fmt: fmt.bytes },
      { key: 'peakHeap', label: 'Peak heap', num: true, fmt: (v) => (v ? fmt.bytes(v) : '–') }
    ], { sort: { key: 'duration', dir: 'desc' }, pageSize: 50 }), { span: 12, flush: true }));
  }

  // ---------------------------------------------------------------- config
  function configTab(el) {
    const grid = h('div', { class: 'grid' }); el.appendChild(grid);
    grid.appendChild(card('Spark properties', table(R.config, [
      { key: 'key', label: 'Property', render: (r) => h('span', { class: 'mono' + (r.flag ? ' flag' : '') }, r.key) },
      { key: 'value', label: 'Value', render: (r) => h('span', { class: 'mono', style: { overflowWrap: 'anywhere' } }, /password|secret|token|credential|access\.?key/i.test(r.key) ? '••••••' : r.value) }
    ], { sort: { key: 'key', dir: 'asc' }, pageSize: 60, placeholder: 'Filter properties…' }), { span: 7, flush: true, hint: 'Red = mentioned by a finding; secrets are masked' }));
    grid.appendChild(card('Executor sizing calculator', calculator(), { span: 5, hint: 'Classic 5-cores-per-executor rule' }));
  }
  function calculator() {
    const p = R.props;
    const inp = (label, v) => { const i = h('input', { class: 'input', type: 'number', value: v, min: 1 }); return [h('label', null, label, i), i]; };
    const [l1, cores] = inp('Cores per node', 16); const [l2, mem] = inp('Memory per node (GB)', 128);
    const [l3, nodes] = inp('Worker nodes', Math.max(1, Math.round((R.totals.executors || 4) / 3)));
    const [l4, cpe] = inp('Cores per executor', Math.min(5, +(p['spark.executor.cores'] || 5)));
    const out = h('div', { class: 'calc-out' });
    const calc = () => {
      const r = A.suggestExecutors({ nodeCores: +cores.value, nodeMemGb: +mem.value, nodes: +nodes.value, coresPerExec: +cpe.value });
      out.textContent = `--num-executors ${r.executors}\n--executor-cores ${r.cores}\n--executor-memory ${r.memoryGb}g\n--conf spark.executor.memoryOverhead=${Math.ceil(r.overheadGb * 1024)}m\n--conf spark.sql.shuffle.partitions=${r.parallelism}\n\n${r.executorsPerNode} executors per node; one slot is left for the YARN application master / driver.`;
    };
    [cores, mem, nodes, cpe].forEach((i) => i.addEventListener('input', calc)); calc();
    return h('div', null, h('div', { class: 'calc' }, l1, l2, l3, l4), out, h('div', { class: 'row mt-8' }, btn('Copy', () => copy(out.textContent.split('\n\n')[0]), { sm: true })));
  }

  // ---------------------------------------------------------------- export
  function markdownSummary() {
    const a = R.app; const t = R.totals; const rs = recs();
    return [`## Spark UI Insights: ${a.name}`, `${a.id} · Spark ${a.sparkVersion} · ${fmt.ms(a.duration)} · score ${R.score}/100`, '',
      `- ${t.jobs} jobs, ${t.stages} stages, ${fmt.num(t.tasks)} tasks (${t.tasksFailed} failed attempts)`,
      `- Input ${fmt.bytes(t.input)}, shuffle ${fmt.bytes(t.shuffleRead)}, disk spill ${fmt.bytes(t.spillDisk)}, GC ${fmt.pct(t.gcPct)}`, '',
      '### Findings', ...R.findings.map((f) => `- **${f.severity.toUpperCase()}** ${f.title}: ${f.detail} _Fix:_ ${f.fix}`),
      rs.length ? '\n### Suggested settings\n' + rs.map((r) => `- \`${r.key}=${r.value}\` (now ${r.now}): ${r.why}`).join('\n') : ''].join('\n');
  }
  function exportJson() {
    const blob = new Blob([JSON.stringify({ snapshot: snap, analysis: { score: R.score, findings: R.findings, totals: R.totals } }, null, 2)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `${(R.app.id || 'spark-app').replace(/[^\w.-]/g, '_')}-insights.json` });
    document.body.appendChild(a); a.click(); a.remove(); toast('Exported');
  }

  load();
})();
