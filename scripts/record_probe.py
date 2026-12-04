#!/usr/bin/env python3
"""Record GitHub Actions schedule probe metrics and rebuild compact summaries.

Storage layout:
- data/daily/YYYY/MM/YYYY-MM-DD.json : raw probe records bucketed by scheduled UTC date
- data/monthly/YYYY-MM.json          : daily rollups per month
- data/summary.json                  : pre-aggregated snapshot for the dashboard UI
"""

from __future__ import annotations

import argparse
import json
import math
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

PEAK_HOURS_UTC = [0, 6, 9, 10, 12, 14, 18, 20]
OFF_MINUTE = 59


def parse_iso_utc(value: str) -> datetime:
    """Parse an ISO-8601 timestamp string into a UTC-aware datetime."""
    text = value.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    dt = datetime.fromisoformat(text)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def format_iso_utc(dt: datetime) -> str:
    """Format a datetime as an ISO-8601 UTC string with trailing Z."""
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_cron_slot(cron: str) -> tuple[int, int]:
    """Extract (hour_utc, minute_utc) from a 5-field daily cron expression."""
    parts = cron.strip().split()
    if len(parts) != 5:
        raise ValueError(f"Expected 5-field cron expression, got: {cron!r}")
    minute = int(parts[0])
    hour = int(parts[1])
    if not (0 <= minute <= 59 and 0 <= hour <= 23):
        raise ValueError(f"Invalid minute/hour in cron expression: {cron!r}")
    return hour, minute


def resolve_scheduled_at(cron: str, created_at: datetime) -> tuple[datetime, int, int]:
    """Find the most recent UTC slot matching (hour, minute) at or before created_at.

    Allows up to 60s of clock skew if a run is created slightly before the nominal second.
    """
    hour, minute = parse_cron_slot(cron)
    candidate = created_at.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if candidate > created_at + timedelta(seconds=60):
        candidate -= timedelta(days=1)
    return candidate, hour, minute


def percentile(sorted_values: list[int | float], p: float) -> float:
    """Compute linear-interpolated percentile on a pre-sorted list."""
    if not sorted_values:
        return 0.0
    if len(sorted_values) == 1:
        return float(sorted_values[0])
    idx = (len(sorted_values) - 1) * p
    lo = math.floor(idx)
    hi = math.ceil(idx)
    if lo == hi:
        return float(sorted_values[lo])
    frac = idx - lo
    return float(sorted_values[lo] + (sorted_values[hi] - sorted_values[lo]) * frac)


def compute_stats(delays: list[int]) -> dict[str, Any] | None:
    """Compute summary statistics (count, avg, median, p95, min, max) in seconds."""
    if not delays:
        return None
    s = sorted(delays)
    return {
        "count": len(s),
        "avg_s": round(sum(s) / len(s), 1),
        "median_s": round(percentile(s, 0.50), 1),
        "p95_s": round(percentile(s, 0.95), 1),
        "min_s": int(s[0]),
        "max_s": int(s[-1]),
    }


def load_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="\n") as fh:
        json.dump(payload, fh, indent=2, sort_keys=False)
        fh.write("\n")


def load_all_probes(data_dir: Path) -> list[dict[str, Any]]:
    """Load all probe entries from data/daily/YYYY/MM/YYYY-MM-DD.json."""
    daily_root = data_dir / "daily"
    if not daily_root.exists():
        return []
    probes: list[dict[str, Any]] = []
    for file_path in sorted(daily_root.rglob("*.json")):
        doc = load_json(file_path, {})
        for item in doc.get("probes", []):
            probes.append(item)
    return probes


def record_probe(
    data_dir: Path,
    cron: str,
    created_at_str: str,
    started_at_str: str,
    run_id: int,
) -> dict[str, Any]:
    """Record a single scheduled probe into its UTC-date daily JSON file."""
    created_at = parse_iso_utc(created_at_str)
    started_at = parse_iso_utc(started_at_str)
    scheduled_at, hour_utc, minute_utc = resolve_scheduled_at(cron, created_at)

    delay_seconds = max(0, int(round((created_at - scheduled_at).total_seconds())))
    runner_wait_seconds = max(0, int(round((started_at - created_at).total_seconds())))
    kind = "top" if minute_utc == 0 else "off"

    entry = {
        "run_id": int(run_id),
        "source": "probe",
        "cron": cron.strip(),
        "hour_utc": hour_utc,
        "minute_utc": minute_utc,
        "kind": kind,
        "scheduled_at": format_iso_utc(scheduled_at),
        "created_at": format_iso_utc(created_at),
        "started_at": format_iso_utc(started_at),
        "delay_seconds": delay_seconds,
        "runner_wait_seconds": runner_wait_seconds,
    }

    date_str = scheduled_at.strftime("%Y-%m-%d")
    daily_path = (
        data_dir
        / "daily"
        / scheduled_at.strftime("%Y")
        / scheduled_at.strftime("%m")
        / f"{date_str}.json"
    )
    doc = load_json(daily_path, {"date": date_str, "probes": []})
    existing = [
        p
        for p in doc.get("probes", [])
        if p.get("run_id") is None or int(p["run_id"]) != int(run_id)
    ]
    existing.append(entry)
    existing.sort(
        key=lambda p: (
            p["scheduled_at"],
            p["created_at"],
            int(p["run_id"]) if p.get("run_id") is not None else -1,
        )
    )
    doc = {"date": date_str, "probes": existing}
    write_json(daily_path, doc)
    return entry


def summarize_day(probes: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute a compact daily summary including top-of-hour vs off-minute averages."""
    all_delays = [int(p["delay_seconds"]) for p in probes]
    top_delays = [int(p["delay_seconds"]) for p in probes if p.get("kind") == "top"]
    off_delays = [int(p["delay_seconds"]) for p in probes if p.get("kind") == "off"]
    all_stats = compute_stats(all_delays) or {
        "count": 0,
        "avg_s": 0.0,
        "median_s": 0.0,
        "p95_s": 0.0,
        "min_s": 0,
        "max_s": 0,
    }
    return {
        "count": all_stats["count"],
        "avg_s": all_stats["avg_s"],
        "median_s": all_stats["median_s"],
        "p95_s": all_stats["p95_s"],
        "min_s": all_stats["min_s"],
        "max_s": all_stats["max_s"],
        "top_count": len(top_delays),
        "top_avg_s": round(sum(top_delays) / len(top_delays), 1) if top_delays else None,
        "off_count": len(off_delays),
        "off_avg_s": round(sum(off_delays) / len(off_delays), 1) if off_delays else None,
    }


def rebuild_aggregates(data_dir: Path, repo: str, now: datetime | None = None) -> dict[str, Any]:
    """Rebuild data/monthly/YYYY-MM.json rollups and data/summary.json."""
    now_dt = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    all_probes = load_all_probes(data_dir)
    all_probes.sort(
        key=lambda p: (
            p["created_at"],
            p["scheduled_at"],
            int(p["run_id"]) if p.get("run_id") is not None else -1,
        )
    )

    by_day: dict[str, list[dict[str, Any]]] = {}
    by_month: dict[str, dict[str, list[dict[str, Any]]]] = {}
    for p in all_probes:
        day_key = p["scheduled_at"][:10]
        month_key = day_key[:7]
        by_day.setdefault(day_key, []).append(p)
        by_month.setdefault(month_key, {}).setdefault(day_key, []).append(p)

    months_list = sorted(by_month.keys())
    for month_key in months_list:
        month_days = {}
        for day_key in sorted(by_month[month_key].keys()):
            month_days[day_key] = summarize_day(by_month[month_key][day_key])
        write_json(
            data_dir / "monthly" / f"{month_key}.json",
            {
                "month": month_key,
                "days": month_days,
            },
        )

    def window_stats(days: int | None) -> dict[str, Any] | None:
        if days is None:
            subset = all_probes
        else:
            cutoff = now_dt - timedelta(days=days)
            subset = [p for p in all_probes if parse_iso_utc(p["created_at"]) >= cutoff]
        if not subset:
            return None
        base = compute_stats([int(p["delay_seconds"]) for p in subset])
        top = [int(p["delay_seconds"]) for p in subset if p.get("kind") == "top"]
        off = [int(p["delay_seconds"]) for p in subset if p.get("kind") == "off"]
        assert base is not None
        base["top_avg_s"] = round(sum(top) / len(top), 1) if top else None
        base["off_avg_s"] = round(sum(off) / len(off), 1) if off else None
        return base

    calendar: dict[str, Any] = {}
    for day_key in sorted(by_day.keys()):
        calendar[day_key] = summarize_day(by_day[day_key])

    trend_cutoff = (now_dt - timedelta(days=90)).strftime("%Y-%m-%d")
    daily_trend = []
    for day_key in sorted(by_day.keys()):
        if day_key >= trend_cutoff:
            dsum = summarize_day(by_day[day_key])
            daily_trend.append(
                {
                    "date": day_key,
                    "count": dsum["count"],
                    "avg_s": dsum["avg_s"],
                    "median_s": dsum["median_s"],
                    "p95_s": dsum["p95_s"],
                    "max_s": dsum["max_s"],
                }
            )

    cutoff_30d = now_dt - timedelta(days=30)
    probes_30d = [p for p in all_probes if parse_iso_utc(p["created_at"]) >= cutoff_30d]

    def build_hourly(subset: list[dict[str, Any]]) -> list[dict[str, Any]]:
        rows = []
        for h in range(24):
            h_all = [int(p["delay_seconds"]) for p in subset if int(p["hour_utc"]) == h]
            h_top = [
                int(p["delay_seconds"])
                for p in subset
                if int(p["hour_utc"]) == h and p.get("kind") == "top"
            ]
            # Pair each :59 pre-peak probe with the :00 hour immediately following it
            h_off = [
                int(p["delay_seconds"])
                for p in subset
                if int(p.get("minute_utc", -1)) == OFF_MINUTE
                and (int(p["hour_utc"]) + 1) % 24 == h
            ]
            rows.append(
                {
                    "hour_utc": h,
                    "is_peak_slot": h in PEAK_HOURS_UTC,
                    "all": compute_stats(h_all),
                    "top": compute_stats(h_top),
                    "off": compute_stats(h_off),
                }
            )
        return rows

    hourly_30d = build_hourly(probes_30d)
    hourly_all = build_hourly(all_probes)

    def build_paired_peaks(subset: list[dict[str, Any]]) -> dict[int, tuple[list[int], list[int]]]:
        """Collect paired live (:59 vs next-minute :00) delays on the exact same slot timestamp."""
        live = [p for p in subset if p.get("source") != "historical"]
        top_by_target: dict[str, list[int]] = {}
        off_by_target: dict[str, list[int]] = {}
        for p in live:
            minute = int(p.get("minute_utc", -1))
            sched_dt = parse_iso_utc(p["scheduled_at"])
            if minute == 0:
                key = format_iso_utc(sched_dt)
                top_by_target.setdefault(key, []).append(int(p["delay_seconds"]))
            elif minute == OFF_MINUTE:
                key = format_iso_utc(sched_dt + timedelta(minutes=1))
                off_by_target.setdefault(key, []).append(int(p["delay_seconds"]))

        paired: dict[int, tuple[list[int], list[int]]] = {h: ([], []) for h in PEAK_HOURS_UTC}
        for target_iso in sorted(set(top_by_target.keys()) & set(off_by_target.keys())):
            target_h = parse_iso_utc(target_iso).hour
            if target_h not in paired:
                continue
            top_avg = int(round(sum(top_by_target[target_iso]) / len(top_by_target[target_iso])))
            off_avg = int(round(sum(off_by_target[target_iso]) / len(off_by_target[target_iso])))
            paired[target_h][0].append(top_avg)
            paired[target_h][1].append(off_avg)
        return paired

    paired_30d = build_paired_peaks(probes_30d)
    paired_all = build_paired_peaks(all_probes)

    peak_comparison = []
    for h in PEAK_HOURS_UTC:
        top_delays, off_delays = paired_30d[h]
        if not top_delays:
            top_delays, off_delays = paired_all[h]
        top_s = compute_stats(top_delays)
        off_s = compute_stats(off_delays)
        diff_s = None
        diff_pct = None
        if top_s and off_s:
            diff_s = round(off_s["avg_s"] - top_s["avg_s"], 1)
            if top_s["avg_s"] > 0:
                diff_pct = round((diff_s / top_s["avg_s"]) * 100.0, 1)
        peak_comparison.append(
            {
                "hour_utc": h,
                "off_hour_utc": (h - 1) % 24,
                "off_minute": OFF_MINUTE,
                "paired_days": len(top_delays),
                "top": top_s,
                "off": off_s,
                "diff_s": diff_s,
                "diff_pct": diff_pct,
            }
        )

    recent = list(reversed(all_probes[-60:]))
    latest = recent[0] if recent else None

    summary = {
        "schema_version": 1,
        "repo": repo,
        "updated_at": format_iso_utc(now_dt),
        "total_probes": len(all_probes),
        "tracked_days": len(by_day),
        "peak_hours_utc": PEAK_HOURS_UTC,
        "off_minute": OFF_MINUTE,
        "latest": latest,
        "windows": {
            "24h": window_stats(1),
            "7d": window_stats(7),
            "30d": window_stats(30),
            "all": window_stats(None),
        },
        "calendar": calendar,
        "daily_trend": daily_trend,
        "hourly_30d": hourly_30d,
        "hourly_all": hourly_all,
        "peak_comparison": peak_comparison,
        "recent": recent,
        "months": months_list,
    }

    write_json(data_dir / "summary.json", summary)
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Record GitHub Actions schedule probe.")
    sub = parser.add_subparsers(dest="cmd", required=True)

    rec = sub.add_parser("record", help="Record a new probe and rebuild summaries")
    rec.add_argument("--data-dir", type=Path, default=Path("data"))
    rec.add_argument("--repo", required=True)
    rec.add_argument("--cron", required=True)
    rec.add_argument("--created-at", required=True)
    rec.add_argument("--started-at", required=True)
    rec.add_argument("--run-id", type=int, required=True)

    reb = sub.add_parser("rebuild", help="Rebuild monthly rollups and summary.json")
    reb.add_argument("--data-dir", type=Path, default=Path("data"))
    reb.add_argument("--repo", required=True)

    args = parser.parse_args()
    if args.cmd == "record":
        entry = record_probe(
            data_dir=args.data_dir,
            cron=args.cron,
            created_at_str=args.created_at,
            started_at_str=args.started_at,
            run_id=args.run_id,
        )
        rebuild_aggregates(data_dir=args.data_dir, repo=args.repo)
        print(
            f"Recorded probe run_id={entry['run_id']} cron='{entry['cron']}' "
            f"scheduled={entry['scheduled_at']} created={entry['created_at']} "
            f"delay={entry['delay_seconds']}s runner_wait={entry['runner_wait_seconds']}s"
        )
    elif args.cmd == "rebuild":
        summary = rebuild_aggregates(data_dir=args.data_dir, repo=args.repo)
        print(
            f"Rebuilt summary: total_probes={summary['total_probes']} "
            f"tracked_days={summary['tracked_days']}"
        )


if __name__ == "__main__":
    main()
