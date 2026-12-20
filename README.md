# Spark UI Insights

> One click on any Spark UI and you get the problems, the evidence and the settings to change.

© 2026 Imudaypamu · Source: [github.com/Imudaypamu/spark-ui-insights](https://github.com/Imudaypamu/spark-ui-insights)

**Spark UI Insights** is a Microsoft Edge and Google Chrome extension for PySpark and Spark developers. Open a Spark application in the Spark UI, Spark History Server, YARN ResourceManager proxy or EMR / Dataproc / Kubernetes UI, then click the toolbar button. The extension reads the Spark REST API from the page you are already on and opens a dashboard. It tells you why the job is slow and what to change.

![Manifest V3](https://img.shields.io/badge/Manifest-V3-1757ac) ![Edge](https://img.shields.io/badge/Edge-supported-0078d7) ![Chrome](https://img.shields.io/badge/Chrome-supported-4285f4) ![Read only](https://img.shields.io/badge/Spark%20API-read%20only-00b894)

## What it finds

| Code | Finding | Evidence used |
|---|---|---|
| SI001 | **Skewed tasks**: the slowest task takes far longer than the median | Task-time quantiles and per-task shuffle/input bytes for the 15 heaviest stages |
| SI002 | **Disk spill** per stage | `memoryBytesSpilled`, `diskBytesSpilled` |
| SI003 | **High GC time**, overall and per executor | `totalGCTime / totalDuration` |
| SI004 | **Small files / tiny tasks** (thousands of sub-200 ms tasks) | Task count and median task time |
| SI005 | **Too little parallelism**: a long stage using a fraction of the cores | Tasks vs total executor cores |
| SI006 | **Failed jobs, stages and task retries** with the first error line | Job and stage status, `failureReason` |
| SI007 | **Executors killed or lost**, e.g. *Container killed by YARN for exceeding memory limits* | Executor `removeReason` |
| SI008 | **AQE turned off** | `spark.sql.adaptive.enabled` |
| SI009 | **Too few shuffle partitions** for the shuffle size, with a suggested number | Largest stage shuffle read ÷ `spark.sql.shuffle.partitions` |
| SI010 | **Broadcast joins disabled** | `spark.sql.autoBroadcastJoinThreshold = -1` |
| SI011 | **Idle executors** (low core utilisation) | Task time vs core-time available |
| SI012 | **Executor sizing** (cores per executor, heap per core) | `spark.executor.cores`, `spark.executor.memory` |
| SI013 | **Stage re-runs** (fetch failures) | Stage attempt ids |
| SI014 | **Row explosion** in joins or `explode()` | Records in vs records out |
| SI015 | **Driver memory nearly full** | Driver peak heap |

The findings add up to a 0-100 **health score**.

## Dashboard

- **Overview**: health gauge, where task time went (CPU / GC / I/O and waits), heaviest stages, all findings, and **recommended settings**. You can copy them as `spark-submit --conf`, a PySpark `SparkSession.builder` or JSON (Glue job parameters, EMR configurations).
- **Stages**: a sortable, filterable table with task time, *max ÷ median* skew, input, shuffle and spill. Click a stage for box plots of task duration, shuffle bytes and GC per task.
- **Jobs**: a job timeline and table.
- **Executors**: removed executors with reasons, GC share and task time per executor, and peak heap.
- **Config**: every Spark property, with secrets masked and the ones mentioned in findings highlighted. Also an **executor sizing calculator** (cores, memory, overhead, shuffle partitions).
- **Copy summary**: a Markdown report for a ticket or pull request. **Export JSON** saves the raw snapshot and analysis.
- The last 12 analyses are kept and can be reopened from the popup.
- **Demo**: open the popup and choose *Open demo dashboard* to see a realistic 30-minute YARN job with every kind of problem.

## Where it works

| UI | Example URL |
|---|---|
| Live driver UI | `http://driver-host:4040/jobs/` |
| Spark History Server | `http://history:18080/history/application_1765…_0042/1/jobs/` (or the list page, where you pick an app) |
| YARN proxy (EMR, Hadoop) | `http://rm:8088/proxy/application_1765…_0042/stages/` |
| Prefixed / gateway UIs | `https://gateway/sparkui/<id>/executors/` (any path before `/jobs`, `/stages`, …) |

## How it works and privacy

- Permissions: `activeTab` and `scripting`, so it only touches the tab you click it on, and only when you click. `storage` and `unlimitedStorage` keep the last 12 snapshots locally.
- The collector runs inside the Spark UI tab, so requests are same-origin and reuse your existing login (Knox, Kerberos-proxied UIs and so on). It only makes `GET` requests to `/api/v1/...`.
- No data leaves your browser. There is no analytics or remote code.

<!-- common:start -->
## Installation

Works in **Microsoft Edge** and **Google Chrome** (Manifest V3, version 114 or newer) and other Chromium browsers.

**From a release**

1. Download `spark-ui-insights-x.y.z.zip` from the [Releases](https://github.com/Imudaypamu/spark-ui-insights/releases) page and unzip it.
2. Open `edge://extensions` (Edge) or `chrome://extensions` (Chrome).
3. Turn on **Developer mode**, click **Load unpacked**, and pick the unzipped folder.
4. Pin the extension from the puzzle-piece menu so its icon stays in the toolbar.

**From source**

```bash
git clone https://github.com/Imudaypamu/spark-ui-insights.git
```
Then use **Load unpacked** on the cloned folder. After you edit a file, click the reload icon on the extension's card.

## Development

| Task | Command |
|---|---|
| Run unit tests | `node test/run.js` |
| Build the store / release zip | `python scripts/package.py` → `dist/spark-ui-insights-<version>.zip` |
| Debug | `edge://extensions` → the extension's card → **Inspect views** (service worker or page) |

Plain JavaScript with **no dependencies, no build step and no remote code**. Everything runs locally in your browser, and nothing is sent anywhere.

```
manifest.json   # Manifest V3
background.js   # service worker
lib/            # logic with no browser APIs (unit-tested in Node)
shared/         # UI kit: ui.css, charts.js (SVG charts), theme.js (light/dark)
icons/          # 16, 32, 48 and 128 px icons
test/           # zero-dependency unit tests
```

## Branching model

| Branch | Purpose |
|---|---|
| `main` | Stable, released code. Every release is tagged. |
| `develop` | Integration branch. Feature branches merge here first. |
| `release` | Release staging: version bump, changelog and final checks before merging into `main`. |

Workflow: `feature/*` → `develop` → `release` → `main` (tagged `vX.Y.Z`).

## License

[MIT](LICENSE) · © 2026 Imudaypamu · Source: [github.com/Imudaypamu/spark-ui-insights](https://github.com/Imudaypamu/spark-ui-insights)
<!-- common:end -->
