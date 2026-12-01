# actions-queue-watch

Public observability dashboard tracking **GitHub Actions `schedule` (cron) queue delays** across all 24 UTC hours and selected global peak off-minute slots.

**Live Dashboard:** https://potatoptt.github.io/actions-queue-watch/

## How It Works

GitHub Actions `schedule` triggers are best-effort and share a global scheduler queue. This repository probes that queue continuously and separates two distinct delays:

- **Scheduler Delay (`created_at - scheduled_at`):** How long GitHub's internal cron scheduler waited before creating the workflow run.
- **Runner Wait (`started_at - created_at`):** How long the created run waited for an `ubuntu-latest` runner to start executing.

### Probe Schedule

Configured in [`.github/workflows/probe.yml`](.github/workflows/probe.yml):

- **All 24 top-of-hour UTC slots:** `0 0 * * *` through `0 23 * * *`
- **8 peak-hour off-minute slots (`:23`):** `23 0 * * *`, `23 6 * * *`, `23 9 * * *`, `23 10 * * *`, `23 12 * * *`, `23 14 * * *`, `23 18 * * *`, `23 20 * * *`

The off-minute probes let the dashboard compare `:00` vs `:23` head-to-head during high-traffic UTC hours.

## Split Data Layout

To keep Git history clean and avoid a single ever-growing JSON file, probe data is partitioned by scheduled UTC date:

```text
data/
  daily/YYYY/MM/YYYY-MM-DD.json   # Raw probes for a single UTC day
  monthly/YYYY-MM.json            # Daily rollups per month
  summary.json                    # Compact pre-aggregated snapshot for the UI
```

The dashboard (`site/`) loads `data/summary.json` on initial render and lazy-loads `data/daily/YYYY/MM/YYYY-MM-DD.json` only when you click a day cell in the calendar heatmap.

## Historical Backfill

Records from `2026-01-31` through `2026-11-30` (`"source": "historical"`, `"run_id": null`) are an anonymized backfill from real GitHub Actions scheduled runs at `10:00`, `14:00`, and `20:00` UTC. All 24 hourly and 8 off-minute probes from `2026-12-01` onward are recorded live by this repository.

## Local Development & Tests

Requires Python 3.10+ (standard library only, no external dependencies):

```bash
python -m unittest discover -s scripts -v
python scripts/record_probe.py rebuild --data-dir data --repo PotatoPTT/actions-queue-watch
```

## AI-Assisted Development

This project — including the Python probe recorder/aggregator, GitHub Actions workflows, dashboard UI, and documentation — was developed with AI assistance.
