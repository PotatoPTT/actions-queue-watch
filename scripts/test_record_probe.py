#!/usr/bin/env python3
"""Unit tests for scripts/record_probe.py."""

from __future__ import annotations

import json
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

from record_probe import rebuild_aggregates, record_probe, resolve_scheduled_at


class RecordProbeTests(unittest.TestCase):
    def test_same_day_delay(self) -> None:
        created = datetime(2026, 11, 30, 22, 12, 1, tzinfo=timezone.utc)
        scheduled, hour, minute = resolve_scheduled_at("0 9 * * *", created)
        self.assertEqual((hour, minute), (9, 0))
        self.assertEqual(scheduled, datetime(2026, 11, 30, 9, 0, 0, tzinfo=timezone.utc))

    def test_cross_midnight_delay(self) -> None:
        created = datetime(2026, 12, 1, 9, 19, 10, tzinfo=timezone.utc)
        scheduled, hour, minute = resolve_scheduled_at("0 20 * * *", created)
        self.assertEqual((hour, minute), (20, 0))
        self.assertEqual(scheduled, datetime(2026, 11, 30, 20, 0, 0, tzinfo=timezone.utc))

    def test_off_minute_and_dedupe_and_rollup(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            data_dir = Path(tmp) / "data"
            e1 = record_probe(
                data_dir=data_dir,
                cron="0 14 * * *",
                created_at_str="2026-12-01T18:30:00Z",
                started_at_str="2026-12-01T18:30:08Z",
                run_id=1001,
            )
            e2 = record_probe(
                data_dir=data_dir,
                cron="59 13 * * *",
                created_at_str="2026-12-01T15:59:00Z",
                started_at_str="2026-12-01T15:59:04Z",
                run_id=1002,
            )
            # Duplicate run_id should replace cleanly
            record_probe(
                data_dir=data_dir,
                cron="59 13 * * *",
                created_at_str="2026-12-01T15:59:00Z",
                started_at_str="2026-12-01T15:59:05Z",
                run_id=1002,
            )
            # Cross-midnight :59 pair (23:59 on Dec 1 paired with 00:00 on Dec 2)
            record_probe(
                data_dir=data_dir,
                cron="59 23 * * *",
                created_at_str="2026-12-02T00:09:00Z",
                started_at_str="2026-12-02T00:09:04Z",
                run_id=1003,
            )
            record_probe(
                data_dir=data_dir,
                cron="0 0 * * *",
                created_at_str="2026-12-02T00:30:00Z",
                started_at_str="2026-12-02T00:30:04Z",
                run_id=1004,
            )
            # Legacy :23 probe should stay recorded but NOT pollute :59 peak_comparison
            record_probe(
                data_dir=data_dir,
                cron="23 14 * * *",
                created_at_str="2026-12-01T14:30:00Z",
                started_at_str="2026-12-01T14:30:04Z",
                run_id=1005,
            )

            self.assertEqual(e1["delay_seconds"], 4 * 3600 + 30 * 60)
            self.assertEqual(e1["runner_wait_seconds"], 8)
            self.assertEqual(e1["kind"], "top")
            self.assertEqual(e2["delay_seconds"], 2 * 3600)
            self.assertEqual(e2["kind"], "off")

            summary = rebuild_aggregates(
                data_dir=data_dir,
                repo="PotatoPTT/actions-queue-watch",
                now=datetime(2026, 12, 2, 20, 0, 0, tzinfo=timezone.utc),
            )
            self.assertEqual(summary["total_probes"], 5)
            self.assertEqual(summary["tracked_days"], 2)
            self.assertEqual(summary["off_minute"], 59)
            self.assertIn("2026-12-01", summary["calendar"])
            self.assertEqual(summary["calendar"]["2026-12-01"]["count"], 4)

            daily_file = data_dir / "daily" / "2026" / "12" / "2026-12-01.json"
            self.assertTrue(daily_file.exists())
            daily_doc = json.loads(daily_file.read_text(encoding="utf-8"))
            self.assertEqual(len(daily_doc["probes"]), 4)
            self.assertTrue((data_dir / "monthly" / "2026-12.json").exists())

            peak14 = next(p for p in summary["peak_comparison"] if p["hour_utc"] == 14)
            self.assertEqual(peak14["off_hour_utc"], 13)
            self.assertEqual(peak14["paired_days"], 1)
            self.assertEqual(peak14["top"]["avg_s"], 16200.0)
            self.assertEqual(peak14["off"]["avg_s"], 7200.0)
            self.assertEqual(peak14["diff_s"], -9000.0)

            peak0 = next(p for p in summary["peak_comparison"] if p["hour_utc"] == 0)
            self.assertEqual(peak0["off_hour_utc"], 23)
            self.assertEqual(peak0["paired_days"], 1)
            self.assertEqual(peak0["top"]["avg_s"], 1800.0)
            self.assertEqual(peak0["off"]["avg_s"], 600.0)
            self.assertEqual(peak0["diff_s"], -1200.0)

    def test_peak_comparison_excludes_historical_and_unpaired(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            data_dir = Path(tmp) / "data"
            daily_file = data_dir / "daily" / "2026" / "11" / "2026-11-30.json"
            daily_file.parent.mkdir(parents=True, exist_ok=True)
            daily_file.write_text(
                json.dumps(
                    {
                        "date": "2026-11-30",
                        "probes": [
                            {
                                "run_id": None,
                                "source": "historical",
                                "cron": "0 10 * * *",
                                "hour_utc": 10,
                                "minute_utc": 0,
                                "kind": "top",
                                "scheduled_at": "2026-11-30T10:00:00Z",
                                "created_at": "2026-11-30T20:00:00Z",
                                "started_at": "2026-11-30T20:00:05Z",
                                "delay_seconds": 36000,
                                "runner_wait_seconds": 5,
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )
            # Only live :59 without a matching live :00 on Dec 1 -> must NOT pair with Nov 30 historical
            record_probe(
                data_dir=data_dir,
                cron="59 9 * * *",
                created_at_str="2026-12-01T10:09:00Z",
                started_at_str="2026-12-01T10:09:04Z",
                run_id=3001,
            )
            summary = rebuild_aggregates(
                data_dir=data_dir,
                repo="PotatoPTT/actions-queue-watch",
                now=datetime(2026, 12, 1, 20, 0, 0, tzinfo=timezone.utc),
            )
            peak10 = next(p for p in summary["peak_comparison"] if p["hour_utc"] == 10)
            self.assertEqual(peak10["paired_days"], 0)
            self.assertIsNone(peak10["top"])
            self.assertIsNone(peak10["off"])
            self.assertIsNone(peak10["diff_s"])

    def test_historical_null_run_id_coexistence(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            data_dir = Path(tmp) / "data"
            daily_file = data_dir / "daily" / "2026" / "11" / "2026-11-30.json"
            daily_file.parent.mkdir(parents=True, exist_ok=True)
            daily_file.write_text(
                json.dumps(
                    {
                        "date": "2026-11-30",
                        "probes": [
                            {
                                "run_id": None,
                                "source": "historical",
                                "cron": "0 10 * * *",
                                "hour_utc": 10,
                                "minute_utc": 0,
                                "kind": "top",
                                "scheduled_at": "2026-11-30T10:00:00Z",
                                "created_at": "2026-11-30T23:00:29Z",
                                "started_at": "2026-11-30T23:00:35Z",
                                "delay_seconds": 46829,
                                "runner_wait_seconds": 6,
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )

            record_probe(
                data_dir=data_dir,
                cron="0 14 * * *",
                created_at_str="2026-11-30T22:00:00Z",
                started_at_str="2026-11-30T22:00:04Z",
                run_id=2001,
            )
            summary = rebuild_aggregates(
                data_dir=data_dir,
                repo="PotatoPTT/actions-queue-watch",
                now=datetime(2026, 12, 1, 20, 0, 0, tzinfo=timezone.utc),
            )
            self.assertEqual(summary["total_probes"], 2)
            doc = json.loads(daily_file.read_text(encoding="utf-8"))
            self.assertEqual(len(doc["probes"]), 2)
            self.assertIsNone(doc["probes"][0]["run_id"])
            self.assertEqual(doc["probes"][1]["run_id"], 2001)


if __name__ == "__main__":
    unittest.main()
