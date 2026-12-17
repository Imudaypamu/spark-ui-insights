/* Spark UI Insights - a realistic demo snapshot in the exact Spark REST API shape. */
(function (root) {
  'use strict';
  const GB = 1024 ** 3, MB = 1024 ** 2;
  function demoSnapshot() {
    let seed = 42; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const t0 = Date.UTC(2026, 11, 17, 1, 0, 0);
    const iso = (t) => new Date(t).toISOString().replace('Z', 'GMT');
    const stageDefs = [
      // [job, name, tasks, runSec, input, shuffleRead, shuffleWrite, spillDisk, p50Sec, maxSec, failed]
      [0, 'parquet at NativeMethodAccessorImpl.java:0', 1, 2, 0, 0, 0, 0, 2, 2, 0],
      [1, 'load at sales_etl.py:41', 18432, 2400, 92 * GB, 0, 0, 0, 0.09, 1.2, 0],
      [1, 'repartition at sales_etl.py:58', 400, 5200, 0, 0, 95 * GB, 0, 11, 24, 0],
      [2, 'load at sales_etl.py:44', 240, 900, 3 * GB, 0, 0, 0, 3.2, 6, 0],
      [2, 'join at sales_etl.py:72', 200, 21000, 0, 180 * GB, 62 * GB, 14 * GB, 31, 560, 9],
      [2, 'groupBy at sales_etl.py:88', 200, 4200, 0, 62 * GB, 8 * GB, 2.5 * GB, 19, 48, 0],
      [3, 'window at sales_etl.py:97', 4, 2600, 0, 8 * GB, 2 * GB, 0, 640, 690, 0],
      [4, 'write at sales_etl.py:120', 200, 3100, 0, 2 * GB, 0, 0, 14, 33, 5],
      [5, 'count at sales_etl.py:131', 200, 140, 0, 0.3 * GB, 0, 0, 0.6, 1.5, 0],
      [6, 'collect at sales_etl.py:135', 1, 1, 0, 0, 0, 0, 1, 1, 0]
    ];
    const stages = []; const summaries = {}; const jobs = [];
    let t = t0 + 40000;
    stageDefs.forEach((d, i) => {
      const [job, name, tasks, runSec, input, sRead, sWrite, spill, p50, max, failed] = d;
      const wall = Math.max(1500, (runSec * 1000) / Math.min(tasks, 160) + max * 1000 * 0.6);
      const st = { status: 'COMPLETE', stageId: i, attemptId: 0, numTasks: tasks, numActiveTasks: 0, numCompleteTasks: tasks, numFailedTasks: failed, numKilledTasks: 0,
        executorRunTime: runSec * 1000, executorCpuTime: runSec * 1e9 * (0.55 + rnd() * 0.3), jvmGcTime: runSec * 1000 * (i === 4 ? 0.19 : 0.04),
        submissionTime: iso(t), firstTaskLaunchedTime: iso(t + 200), completionTime: iso(t + wall), inputBytes: input, inputRecords: Math.round(input / 120),
        outputBytes: i === 7 ? 41 * GB : 0, outputRecords: i === 7 ? 3.1e8 : 0, shuffleReadBytes: sRead, shuffleReadRecords: Math.round(sRead / 110),
        shuffleWriteBytes: sWrite, shuffleWriteRecords: Math.round(sWrite / 105), memoryBytesSpilled: spill * 3.2, diskBytesSpilled: spill, name, details: name, schedulingPool: 'default' };
      stages.push(st);
      if (tasks > 1) {
        const p = (x) => Math.round(x * 1000);
        summaries[i + '.0'] = { quantiles: [0, 0.25, 0.5, 0.75, 1], executorRunTime: [p(p50 * 0.3), p(p50 * 0.8), p(p50), p(p50 * 1.25), p(max)], jvmGcTime: [0, 20, 60, 120, p(max * 0.05)],
          shuffleReadMetrics: { readBytes: sRead ? [sRead / tasks * 0.4, sRead / tasks * 0.85, sRead / tasks * 0.9, sRead / tasks * 1.1, i === 4 ? sRead / tasks * 22 : sRead / tasks * 2] : [0, 0, 0, 0, 0] },
          inputMetrics: { bytesRead: input ? [input / tasks * 0.5, input / tasks * 0.9, input / tasks, input / tasks * 1.1, input / tasks * 1.8] : [0, 0, 0, 0, 0] },
          memoryBytesSpilled: [0, 0, 0, spill ? spill / tasks : 0, spill ? spill / 4 : 0], diskBytesSpilled: [0, 0, 0, 0, spill ? spill / 5 : 0] };
      }
      let j = jobs.find((x) => x.jobId === job);
      if (!j) { j = { jobId: job, name, description: job === 4 ? 'Write curated.sales_daily' : undefined, submissionTime: iso(t - 100), stageIds: [], status: 'SUCCEEDED', numTasks: 0, numCompletedTasks: 0, numFailedTasks: 0, numSkippedTasks: 0, numKilledTasks: 0, numActiveStages: 0, numCompletedStages: 0, numSkippedStages: 0, numFailedStages: 0 }; jobs.push(j); }
      j.stageIds.push(i); j.numTasks += tasks; j.numCompletedTasks += tasks; j.numFailedTasks += failed; j.numCompletedStages++; j.completionTime = iso(t + wall + 100);
      t += wall + 1500 + rnd() * 4000;
    });
    stages.push({ status: 'SKIPPED', stageId: 10, attemptId: 0, numTasks: 200, name: 'join at sales_etl.py:72', executorRunTime: 0 });
    const end = t + 25000;
    const executors = [{ id: 'driver', hostPort: 'ip-10-0-1-10.ec2.internal:41235', isActive: true, totalCores: 0, totalTasks: 0, totalDuration: 0, totalGCTime: 0, maxMemory: 7.5 * GB, memoryUsed: 120 * MB, addTime: iso(t0), peakMemoryMetrics: { JVMHeapMemory: 2.1 * GB } }];
    for (let e = 1; e <= 20; e++) {
      const lost = e === 7 || e === 13;
      const dur = (lost ? 0.45 : 1) * (end - t0 - 30000) * 0.42 * 4 * (0.8 + rnd() * 0.4);
      executors.push({ id: String(e), hostPort: `ip-10-0-${2 + (e % 5)}-${20 + e}.ec2.internal:${36000 + e}`, isActive: !lost, rddBlocks: 0, memoryUsed: 900 * MB * rnd(), diskUsed: 0,
        totalCores: 4, maxTasks: 4, activeTasks: 0, failedTasks: lost ? 6 : (e === 3 ? 4 : 0), completedTasks: 800 + Math.round(rnd() * 600), totalTasks: 1000 + Math.round(rnd() * 600),
        totalDuration: dur, totalGCTime: dur * (e === 4 || e === 11 ? 0.27 : 0.05 + rnd() * 0.04), totalInputBytes: 95 * GB / 20, totalShuffleRead: 252 * GB / 20, totalShuffleWrite: 167 * GB / 20,
        maxMemory: 8.4 * GB, addTime: iso(t0 + 20000), removeTime: lost ? iso(t0 + (end - t0) * 0.55) : undefined,
        removeReason: lost ? 'Container killed by YARN for exceeding physical memory limits. 15.2 GB of 15 GB physical memory used. Consider boosting spark.executor.memoryOverhead.' : undefined,
        isExcluded: false, peakMemoryMetrics: { JVMHeapMemory: 7.9 * GB * (0.7 + rnd() * 0.3) } });
    }
    const props = { 'spark.app.name': 'sales_etl_daily', 'spark.master': 'yarn', 'spark.submit.deployMode': 'cluster', 'spark.executor.instances': '20', 'spark.executor.cores': '4',
      'spark.executor.memory': '12g', 'spark.executor.memoryOverhead': '2g', 'spark.driver.memory': '8g', 'spark.sql.adaptive.enabled': 'false', 'spark.sql.shuffle.partitions': '200',
      'spark.sql.autoBroadcastJoinThreshold': '-1', 'spark.dynamicAllocation.enabled': 'false', 'spark.serializer': 'org.apache.spark.serializer.KryoSerializer',
      'spark.sql.sources.partitionOverwriteMode': 'dynamic', 'spark.hadoop.fs.s3a.connection.maximum': '200', 'spark.eventLog.enabled': 'true' };
    return {
      version: 1, collectedAt: end, demo: true,
      source: { href: 'https://demo.local/history/application_1765933200000_0042/1/jobs/', apiRoot: 'https://demo.local/api/v1', kind: 'history', appId: 'application_1765933200000_0042', attempt: '1' },
      app: { id: 'application_1765933200000_0042', name: 'sales_etl_daily', attempts: [{ attemptId: '1', startTime: iso(t0), endTime: iso(end), lastUpdated: iso(end), duration: end - t0, sparkUser: 'hadoop', completed: true, appSparkVersion: '3.5.1' }] },
      jobs, stages, executors, sql: [],
      environment: { runtime: { javaVersion: '17.0.12', scalaVersion: 'version 2.12.18' }, sparkProperties: Object.entries(props), hadoopProperties: [], systemProperties: [], classpathEntries: [] },
      summaries, warnings: []
    };
  }
  const api = { demoSnapshot };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SparkDemo = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
