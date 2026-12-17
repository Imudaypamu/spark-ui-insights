/*
 * Spark UI Insights - analysis. Pure functions over a snapshot of the Spark REST API
 * (applications, jobs, stages, executors, environment, task summaries).
 */
(function (root) {
  'use strict';
  const KB = 1024, MB = KB * 1024, GB = MB * 1024;
  const WEIGHT = { critical: 20, serious: 10, warning: 5, info: 1 };

  function sparkTime(t) {
    if (t === undefined || t === null || t === '') return null;
    if (typeof t === 'number') return t;
    const v = Date.parse(String(t).replace(/GMT$/, 'Z'));
    return isNaN(v) ? null : v;
  }
  const sum = (arr, f) => arr.reduce((a, x) => a + (+f(x) || 0), 0);
  const q = (arr, i) => (Array.isArray(arr) && arr.length > i ? +arr[i] || 0 : 0);
  function bytes(b) {
    const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']; let i = 0; let v = Math.abs(b || 0);
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return (i === 0 ? v : v.toFixed(v < 10 ? 1 : 0)) + ' ' + u[i];
  }
  function dur(ms) {
    if (!ms && ms !== 0) return '–';
    if (ms < 1000) return Math.round(ms) + ' ms';
    const s = ms / 1000; if (s < 60) return s.toFixed(s < 10 ? 1 : 0) + ' s';
    const m = Math.floor(s / 60); if (m < 60) return m + 'm ' + Math.round(s % 60) + 's';
    return Math.floor(m / 60) + 'h ' + (m % 60) + 'm';
  }
  function parseSize(v) {
    const m = /^\s*(\d+(?:\.\d+)?)\s*([kmgtp]?)b?\s*$/i.exec(String(v || ''));
    if (!m) return null;
    return +m[1] * ({ '': 1, k: KB, m: MB, g: GB, t: GB * 1024, p: GB * 1024 * 1024 }[m[2].toLowerCase()]);
  }
  function shortName(name) {
    const s = String(name || '').replace(/\s+/g, ' ').trim();
    const m = /^(.+?) at (\S+?):(\d+)$/.exec(s);
    return m ? `${m[1]} at ${m[2]}:${m[3]}` : s;
  }

  function analyze(snap) {
    const app0 = snap.app || {}; const att = (app0.attempts || [])[0] || {};
    const props = {};
    ((snap.environment && snap.environment.sparkProperties) || []).forEach(([k, v]) => { props[k] = v; });
    const start = sparkTime(att.startTime) || att.startTimeEpoch || null;
    const end = att.completed ? (sparkTime(att.endTime) || att.endTimeEpoch) : (sparkTime(att.lastUpdated) || snap.collectedAt || null);
    const app = {
      id: app0.id || (snap.source && snap.source.appId) || '', name: app0.name || props['spark.app.name'] || 'Spark application',
      user: att.sparkUser || props['spark.user'] || '', sparkVersion: att.appSparkVersion || '', start, end,
      duration: att.duration || (start && end ? end - start : 0), completed: att.completed !== false,
      master: props['spark.master'] || '', deployMode: props['spark.submit.deployMode'] || ''
    };

    const jobs = (snap.jobs || []).map((j) => {
      const s = sparkTime(j.submissionTime); const e = sparkTime(j.completionTime) || (j.status === 'RUNNING' ? snap.collectedAt : s);
      return { id: j.jobId, name: shortName(j.name), description: j.description || '', status: j.status, start: s, end: e, duration: s && e ? e - s : 0, stageIds: j.stageIds || [], tasks: j.numTasks, failedTasks: j.numFailedTasks || 0, sqlId: j.sqlExecutionId };
    }).sort((a, b) => a.id - b.id);

    const allStages = (snap.stages || []);
    const stages = allStages.filter((s) => s.status !== 'SKIPPED' && s.status !== 'PENDING').map((s) => {
      const sum0 = (snap.summaries || {})[s.stageId + '.' + s.attemptId];
      const st = sparkTime(s.submissionTime) || sparkTime(s.firstTaskLaunchedTime); const en = sparkTime(s.completionTime) || (s.status === 'ACTIVE' ? snap.collectedAt : st);
      const row = {
        key: s.stageId + '.' + s.attemptId, id: s.stageId, attempt: s.attemptId, name: shortName(s.name), status: s.status, tasks: s.numTasks || 0,
        failedTasks: s.numFailedTasks || 0, start: st, end: en, duration: st && en ? en - st : 0, runTime: s.executorRunTime || 0,
        cpuTime: (s.executorCpuTime || 0) / 1e6, gcTime: s.jvmGcTime || 0,
        input: s.inputBytes || 0, inputRecords: s.inputRecords || 0, output: s.outputBytes || 0, shuffleRead: s.shuffleReadBytes || 0, shuffleReadRecords: s.shuffleReadRecords || 0,
        shuffleWrite: s.shuffleWriteBytes || 0, shuffleWriteRecords: s.shuffleWriteRecords || 0, spillMem: s.memoryBytesSpilled || 0, spillDisk: s.diskBytesSpilled || 0,
        failureReason: s.failureReason || '', summary: null, skew: null, p50: null, max: null
      };
      if (sum0 && Array.isArray(sum0.executorRunTime)) {
        row.summary = sum0;
        row.min = q(sum0.executorRunTime, 0); row.p25 = q(sum0.executorRunTime, 1); row.p50 = q(sum0.executorRunTime, 2); row.p75 = q(sum0.executorRunTime, 3); row.max = q(sum0.executorRunTime, 4);
        row.skew = row.max / Math.max(row.p50, 1);
        const rb = sum0.shuffleReadMetrics && (sum0.shuffleReadMetrics.readBytes || sum0.shuffleReadMetrics.totalBytesRead);
        const ib = sum0.inputMetrics && sum0.inputMetrics.bytesRead;
        const arr = rb && q(rb, 4) ? rb : ib;
        if (arr && q(arr, 4)) { row.bytesP50 = q(arr, 2); row.bytesMax = q(arr, 4); row.bytesSkew = row.bytesMax / Math.max(row.bytesP50, 1); }
      }
      return row;
    }).sort((a, b) => (a.start || 0) - (b.start || 0) || a.id - b.id);

    const execAll = (snap.executors || []).map((e) => ({
      id: String(e.id), host: String(e.hostPort || '').split(':')[0], cores: e.totalCores || 0, active: e.isActive !== false,
      tasks: e.totalTasks || 0, failed: e.failedTasks || 0, duration: e.totalDuration || 0, gcTime: e.totalGCTime || 0,
      gcPct: e.totalDuration ? (e.totalGCTime || 0) / e.totalDuration : 0, input: e.totalInputBytes || 0, shuffleRead: e.totalShuffleRead || 0, shuffleWrite: e.totalShuffleWrite || 0,
      maxMemory: e.maxMemory || 0, memoryUsed: e.memoryUsed || 0, diskUsed: e.diskUsed || 0, removeReason: e.removeReason || '', addTime: sparkTime(e.addTime), removeTime: sparkTime(e.removeTime),
      peakHeap: e.peakMemoryMetrics ? e.peakMemoryMetrics.JVMHeapMemory || 0 : 0, excluded: !!(e.isExcluded || e.isBlacklisted)
    }));
    const executors = execAll.filter((e) => e.id !== 'driver');
    const driver = execAll.find((e) => e.id === 'driver') || null;
    const cores = sum(executors, (e) => e.cores);

    const totals = {
      jobs: jobs.length, jobsFailed: jobs.filter((j) => j.status === 'FAILED').length,
      stages: stages.length, stagesFailed: stages.filter((s) => s.status === 'FAILED').length, stagesSkipped: allStages.filter((s) => s.status === 'SKIPPED').length,
      tasks: sum(stages, (s) => s.tasks), tasksFailed: sum(stages, (s) => s.failedTasks),
      executors: executors.length, executorsLost: executors.filter((e) => !e.active && e.removeReason).length, cores,
      input: sum(stages, (s) => s.input), output: sum(stages, (s) => s.output), shuffleRead: sum(stages, (s) => s.shuffleRead), shuffleWrite: sum(stages, (s) => s.shuffleWrite),
      spillMem: sum(stages, (s) => s.spillMem), spillDisk: sum(stages, (s) => s.spillDisk),
      runTime: sum(stages, (s) => s.runTime), cpuTime: sum(stages, (s) => s.cpuTime), gcTime: sum(executors, (e) => e.gcTime), execDuration: sum(executors, (e) => e.duration)
    };
    totals.gcPct = totals.execDuration ? totals.gcTime / totals.execDuration : 0;
    totals.cpuPct = totals.runTime ? Math.min(1, totals.cpuTime / totals.runTime) : 0;
    // core utilisation: task time / (core-seconds available while executors were alive)
    let coreTime = 0;
    executors.forEach((e) => { const a = e.addTime || app.start; const r = e.removeTime || app.end; if (a && r && r > a) coreTime += (r - a) * e.cores; });
    totals.utilisation = coreTime ? Math.min(1, totals.execDuration / coreTime) : null;

    const findings = [];
    const add = (f) => findings.push(f);

    // ---- skew
    stages.filter((s) => s.skew !== null && s.max >= 30000 && s.skew >= 4).sort((a, b) => b.max - a.max).slice(0, 6).forEach((s) => add({
      code: 'SI001', severity: s.skew >= 10 && s.max >= 120000 ? 'serious' : 'warning', stage: s.key,
      title: `Skewed tasks in stage ${s.id}`,
      detail: `Slowest task ${dur(s.max)} vs median ${dur(s.p50)} (${s.skew.toFixed(1)}×)${s.bytesSkew >= 3 ? `; biggest task reads ${bytes(s.bytesMax)} vs median ${bytes(s.bytesP50)}` : ''}. ${s.name}`,
      fix: 'Turn on AQE skew join (spark.sql.adaptive.skewJoin.enabled), salt the hot key, broadcast the smaller side, or filter nulls / default keys before the join.'
    }));
    // ---- spill
    stages.filter((s) => s.spillDisk > 0).sort((a, b) => b.spillDisk - a.spillDisk).slice(0, 5).forEach((s) => add({
      code: 'SI002', severity: s.spillDisk >= 10 * GB ? 'serious' : s.spillDisk >= GB ? 'warning' : 'info', stage: s.key,
      title: `Stage ${s.id} spilled ${bytes(s.spillDisk)} to disk`,
      detail: `Memory spill ${bytes(s.spillMem)}, disk spill ${bytes(s.spillDisk)} across ${s.tasks} tasks. ${s.name}`,
      fix: 'Use more, smaller partitions for this shuffle (spark.sql.shuffle.partitions or AQE advisoryPartitionSizeInBytes), give executors more memory per core, or reduce columns/rows before the wide operation.'
    }));
    // ---- GC
    const gcHeavy = executors.filter((e) => e.duration > 60000 && e.gcPct >= 0.1).sort((a, b) => b.gcPct - a.gcPct);
    if (totals.gcPct >= 0.1 || gcHeavy.length) add({
      code: 'SI003', severity: totals.gcPct >= 0.2 || (gcHeavy[0] && gcHeavy[0].gcPct >= 0.3) ? 'serious' : 'warning',
      title: `High garbage collection time (${(totals.gcPct * 100).toFixed(1)}% overall)`,
      detail: gcHeavy.length ? `Executors ${gcHeavy.slice(0, 5).map((e) => `${e.id} (${(e.gcPct * 100).toFixed(0)}%)`).join(', ')} spend 10%+ of task time in GC.` : 'Task time spent in JVM garbage collection is above 10%.',
      fix: 'Give each core more heap (raise spark.executor.memory or lower spark.executor.cores), avoid caching large deserialized datasets (use MEMORY_AND_DISK_SER), and prefer DataFrame operations over Python/Scala UDF object churn.'
    });
    // ---- tiny tasks / small files
    stages.filter((s) => s.tasks >= 1000 && ((s.p50 !== null && s.p50 < 200) || (s.p50 === null && s.runTime / s.tasks < 150))).slice(0, 4).forEach((s) => add({
      code: 'SI004', severity: s.tasks >= 10000 ? 'warning' : 'info', stage: s.key,
      title: s.input > 0 ? `Small files: ${s.tasks.toLocaleString()} tiny read tasks in stage ${s.id}` : `Too many tiny tasks in stage ${s.id}`,
      detail: `${s.tasks.toLocaleString()} tasks, median ${dur(s.p50 !== null ? s.p50 : s.runTime / s.tasks)} each - scheduling overhead dominates. ${s.input > 0 ? `Average ${bytes(s.input / s.tasks)} read per task.` : ''}`,
      fix: s.input > 0 ? 'Compact the source (target 128-512 MB files), raise spark.sql.files.maxPartitionBytes, or read with fewer partitions.' : 'Lower spark.sql.shuffle.partitions or enable AQE partition coalescing (spark.sql.adaptive.coalescePartitions.enabled).'
    }));
    // ---- too little parallelism
    if (cores > 0) stages.filter((s) => s.tasks > 0 && s.tasks < cores / 2 && s.duration >= 120000).slice(0, 4).forEach((s) => add({
      code: 'SI005', severity: 'warning', stage: s.key,
      title: `Stage ${s.id} uses ${s.tasks} of ${cores} cores`,
      detail: `${dur(s.duration)} stage with only ${s.tasks} task${s.tasks === 1 ? '' : 's'} - most of the cluster sits idle. ${s.name}`,
      fix: 'Repartition before this step (for example df.repartition(' + Math.max(cores * 2, 8) + ')), split large non-splittable files (gzip), or avoid coalesce(1) / window functions without partitionBy.'
    }));
    // ---- failures
    if (totals.jobsFailed || totals.stagesFailed) add({
      code: 'SI006', severity: 'critical', title: `${totals.jobsFailed} failed job${totals.jobsFailed === 1 ? '' : 's'}, ${totals.stagesFailed} failed stage${totals.stagesFailed === 1 ? '' : 's'}`,
      detail: stages.filter((s) => s.status === 'FAILED').slice(0, 3).map((s) => `Stage ${s.id}: ${String(s.failureReason).split('\n')[0].slice(0, 200)}`).join(' | ') || 'See the failed jobs in the Spark UI.',
      fix: 'Open the failed stage in the Spark UI and read the first task error; fetch failures usually mean lost executors (see memory findings).'
    });
    else if (totals.tasksFailed) add({
      code: 'SI006', severity: totals.tasksFailed > 50 ? 'warning' : 'info', title: `${totals.tasksFailed} task attempts failed and were retried`,
      detail: 'The application succeeded, but retries cost time. ' + stages.filter((s) => s.failedTasks).slice(0, 4).map((s) => `stage ${s.id}: ${s.failedTasks}`).join(', '),
      fix: 'Check executor logs for OOM or fetch failures. Persistent retries on one host suggest a bad node.'
    });
    // ---- lost executors
    const killed = executors.filter((e) => /exceed|memory|oom|killed|exit code (137|143|52)|lost/i.test(e.removeReason));
    if (killed.length) add({
      code: 'SI007', severity: 'critical', title: `${killed.length} executor${killed.length === 1 ? ' was' : 's were'} killed or lost`,
      detail: [...new Set(killed.map((e) => e.removeReason.split('\n')[0].slice(0, 160)))].slice(0, 3).join(' | '),
      fix: /overhead|physical memory|exceeding memory/i.test(killed.map((e) => e.removeReason).join(' ')) ? `Raise spark.executor.memoryOverhead (now ${props['spark.executor.memoryOverhead'] || 'default 10%'}) - off-heap memory (Python workers, Arrow, netty) went over the container limit.` : 'Raise executor memory, reduce cores per executor, or look for data skew on those hosts.'
    });
    // ---- config
    const aqe = props['spark.sql.adaptive.enabled'];
    const ver = parseFloat(app.sparkVersion) || 0;
    if (aqe === 'false' || (!aqe && ver && ver < 3.2)) add({
      code: 'SI008', severity: 'warning', title: 'Adaptive Query Execution is off',
      detail: `spark.sql.adaptive.enabled = ${aqe || 'unset (off before Spark 3.2)'}. AQE coalesces small partitions, splits skewed ones and switches to broadcast joins at runtime.`,
      fix: 'Set spark.sql.adaptive.enabled=true (and keep spark.sql.adaptive.skewJoin.enabled=true).'
    });
    const maxShuffle = Math.max(0, ...stages.map((s) => s.shuffleRead));
    const sp = +(props['spark.sql.shuffle.partitions'] || 200);
    if (maxShuffle / sp > 512 * MB) {
      const rec = Math.ceil(maxShuffle / (200 * MB) / 100) * 100;
      add({ code: 'SI009', severity: 'warning', title: `${sp} shuffle partitions is too few for ${bytes(maxShuffle)} of shuffle`,
        detail: `The biggest shuffle averages ${bytes(maxShuffle / sp)} per partition (aim for 100-200 MB).`,
        fix: aqe === 'false' ? `Set spark.sql.shuffle.partitions to about ${rec}.` : `Set spark.sql.shuffle.partitions (or spark.sql.adaptive.coalescePartitions.initialPartitionNum) to about ${rec}; AQE will coalesce down when partitions are small.` });
    }
    if (props['spark.sql.autoBroadcastJoinThreshold'] === '-1') add({
      code: 'SI010', severity: 'info', title: 'Broadcast joins are disabled',
      detail: 'spark.sql.autoBroadcastJoinThreshold = -1, so every join shuffles both sides.',
      fix: 'Remove the setting (default 10 MB) or raise it to about 100 MB-1 GB if driver memory allows; use broadcast() hints for known small tables.'
    });
    if (totals.utilisation !== null && totals.utilisation < 0.4 && app.duration > 10 * 60000) add({
      code: 'SI011', severity: props['spark.dynamicAllocation.enabled'] === 'true' ? 'info' : 'warning',
      title: `Executors were busy only ${(totals.utilisation * 100).toFixed(0)}% of the time`,
      detail: `Task time used ${(totals.utilisation * 100).toFixed(0)}% of the available core time - the rest was idle (driver work, small stages, waiting on I/O).`,
      fix: props['spark.dynamicAllocation.enabled'] === 'true' ? 'Lower spark.dynamicAllocation.executorIdleTimeout or maxExecutors, and look for long driver-side steps between jobs.' : 'Enable spark.dynamicAllocation.enabled (with shuffle tracking or the external shuffle service), or use fewer executors.'
    });
    const ec = +(props['spark.executor.cores'] || 0); const em = parseSize(props['spark.executor.memory']);
    if (ec > 5) add({ code: 'SI012', severity: 'info', title: `${ec} cores per executor`, detail: 'Executors with more than 5 cores tend to suffer from HDFS/S3 client throughput limits and long GC pauses.', fix: 'Use 4-5 cores per executor and more executors.' });
    if (ec && em && em / ec < 1.5 * GB) add({ code: 'SI012', severity: 'warning', title: `Only ${bytes(em / ec)} heap per core`, detail: `spark.executor.memory=${props['spark.executor.memory']} for ${ec} cores.`, fix: 'Aim for 2-4 GB per core, especially for joins, aggregations and wide rows.' });
    const retried = stages.filter((s) => s.attempt > 0);
    if (retried.length) add({ code: 'SI013', severity: 'warning', title: `${retried.length} stage${retried.length === 1 ? ' was' : 's were'} re-run`, detail: 'Stage attempts > 0 mean shuffle output was lost (fetch failures), usually after executors died: ' + retried.slice(0, 5).map((s) => `${s.id}.${s.attempt}`).join(', '), fix: 'Fix the executor losses first; enable spark.decommission and shuffle tracking on spot / preemptible nodes.' });
    stages.filter((s) => { const inRec = s.inputRecords + s.shuffleReadRecords; return inRec > 0 && s.shuffleWriteRecords + 0 > 1e8 && s.shuffleWriteRecords / inRec >= 10; }).slice(0, 3).forEach((s) => add({
      code: 'SI014', severity: 'warning', stage: s.key, title: `Row explosion in stage ${s.id}`,
      detail: `${(s.inputRecords + s.shuffleReadRecords).toLocaleString()} rows in, ${s.shuffleWriteRecords.toLocaleString()} rows out (${(s.shuffleWriteRecords / (s.inputRecords + s.shuffleReadRecords)).toFixed(0)}×). ${s.name}`,
      fix: 'Check join keys for duplicates or nulls (many-to-many join), and explode() calls on large arrays.'
    }));
    if (driver && driver.maxMemory && driver.peakHeap && driver.peakHeap / driver.maxMemory > 0.9) add({ code: 'SI015', severity: 'warning', title: 'Driver memory nearly full', detail: `Peak driver heap ${bytes(driver.peakHeap)}.`, fix: 'Avoid collect() / toPandas() on large data; raise spark.driver.memory.' });

    findings.forEach((f) => { f.severityLabel = f.severity; });
    const score = Math.max(0, 100 - sum(findings, (f) => WEIGHT[f.severity] || 0));
    const topStages = [...stages].sort((a, b) => b.runTime - a.runTime).slice(0, 10);
    const config = Object.keys(props).sort().map((k) => ({ key: k, value: props[k], flag: findings.some((f) => (f.detail + f.fix + f.title).includes(k)) }));
    return { app, totals, jobs, stages, executors, driver, findings, score, topStages, props, config, warnings: snap.warnings || [] };
  }

  /** Executor sizing helper used on the Config tab. */
  function suggestExecutors({ nodeCores, nodeMemGb, nodes, overheadPct = 0.1, coresPerExec = 5, reserveCores = 1, reserveMemGb = 1 }) {
    const usableCores = Math.max(1, nodeCores - reserveCores);
    const perNode = Math.max(1, Math.floor(usableCores / coresPerExec));
    const memPer = (nodeMemGb - reserveMemGb) / perNode;
    const heap = Math.max(1, Math.floor(memPer / (1 + overheadPct)));
    return { executorsPerNode: perNode, executors: Math.max(1, perNode * nodes - 1), cores: coresPerExec, memoryGb: heap, overheadGb: Math.max(0.384, +(memPer - heap).toFixed(1)), parallelism: perNode * nodes * coresPerExec * 2 };
  }

  const api = { analyze, sparkTime, parseSize, bytes, dur, shortName, suggestExecutors };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SparkAnalyze = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
