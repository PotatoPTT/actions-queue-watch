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
- **8 pre-peak slots (`:59`, 1 minute before peak `:00` hours):** `59 23 * * *`, `59 5 * * *`, `59 8 * * *`, `59 9 * * *`, `59 11 * * *`, `59 13 * * *`, `59 17 * * *`, `59 19 * * *`

The pre-peak probes let the dashboard compare `:59` vs the immediately following `:00` slot head-to-head on paired live runs (for example `09:59` vs `10:00` UTC, and `23:59` vs `00:00` UTC). Early `:23` probes collected on Dec 2–4, 2026 remain preserved in the raw daily files.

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
