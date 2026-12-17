# Changelog

## 1.0.0

- First release: one-click analysis of the Spark UI, History Server and YARN proxy through the Spark REST API.
- 15 checks (skew, spill, GC, small files, parallelism, failures, lost executors, AQE, shuffle partitions, broadcast, utilisation, sizing, re-runs, row explosion, driver memory).
- Dashboard with overview, stages (box plots), jobs, executors and config, plus recommended settings and an executor sizing calculator.
- Markdown summary, JSON export, last 12 analyses kept, demo mode.
