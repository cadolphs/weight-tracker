"""Golden files for the TypeScript core, generated from the Python core (ADR-016).

Run from the repository root:

    uv run python scripts/goldens/generate.py                 # the fixed synthetic records
    uv run python scripts/goldens/generate.py --db weight.db  # plus a real SQLite record (slice 2)

Every number is written as Python's repr (shortest round-trip), every string
exactly as the Python shell phrases it, so the TypeScript suite can assert
bit-for-bit equality. The synthetic records are deterministic (seeded) and
committed; a real record (``--db``) is written under ``--name`` (default
``real-history``) and is NOT meant for the repository -- the owner's history
stays private. Without ``--db`` the script never touches a database.
"""

from __future__ import annotations

import argparse
import json
import random
import sqlite3
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

from weight_tracker.core.axis import y_axis_range
from weight_tracker.core.glance import quantize_rate, rate_glyph
from weight_tracker.core.picture import Picture, picture_of
from weight_tracker.core.trail import Event, kpi_report, parse_study_signal, speed_summary
from weight_tracker.core.trend import windowed_series
from weight_tracker.core.types import (
    Entry,
    Rejected,
    Saved,
    TimeScale,
    day_label,
    entries_in_window,
)
from weight_tracker.core.validation import (
    bounded_day_frame,
    is_backdated,
    validate_entry_date,
    validate_weight,
)
from weight_tracker.web.views import entry_row, glance_display_text

OUT_DIR = Path(__file__).resolve().parents[2] / "tests" / "app" / "goldens"


# --------------------------------------------------------------------- records


def _steady(first: date, days: int, kg: float) -> list[Entry]:
    return [Entry(day=first + timedelta(days=i), weight_kg=kg) for i in range(days)]


def _random_walk(seed: int, first: date, days: int, start_kg: float, gap_every: int) -> list[Entry]:
    rng = random.Random(seed)
    entries = []
    level = start_kg
    for i in range(days):
        level += rng.uniform(-0.05, 0.03)
        if gap_every and i % gap_every == gap_every - 1:
            continue  # an honest gap
        noise = rng.gauss(0, 0.45)
        kg = round(level + noise, 1)
        kg = min(max(kg, 30.0), 250.0)
        entries.append(
            Entry(day=first + timedelta(days=i), weight_kg=kg, entry_ms=rng.randint(1500, 9000))
        )
    return entries


def synthetic_records() -> dict[str, list[Entry]]:
    """Fixed records covering: one entry, a young record below the 7-day span, the
    sushi spike, a vacation gap, a long noisy walk with gaps across a leap day,
    exact-tie-prone values, and a stalled month (ADR-012 falsifiers)."""
    sushi = _steady(date(2026, 7, 7), 15, 82.3) + [Entry(date(2026, 7, 22), 83.6)]
    vacation = _steady(date(2026, 3, 18), 23, 82.3) + [Entry(date(2026, 4, 18), 82.9)]
    worked = [
        Entry(date(2026, 7, 1), 82.0),
        Entry(date(2026, 7, 2), 82.6),
        Entry(date(2026, 7, 4), 82.1),
        Entry(date(2026, 7, 5), 81.9),
        Entry(date(2026, 7, 8), 82.3),
        Entry(date(2026, 7, 9), 81.7),
    ]
    stalled = [
        Entry(date(2026, 8, 1) + timedelta(days=i), kg)
        for i, kg in enumerate([77.1, 77.3, 77.2, 77.1, 77.3, 77.2, 77.2, 77.1, 77.3, 77.2] * 4)
        if date(2026, 8, 1) + timedelta(days=i) <= date(2026, 9, 4)
    ]
    return {
        "single-entry": [Entry(date(2026, 7, 21), 82.4, entry_ms=4200)],
        "young-record": _steady(date(2026, 7, 20), 4, 82.0),
        "worked-example": worked,
        "sushi-spike": sushi,
        "vacation-gap": vacation,
        "stalled-month": stalled,
        "falling-fortnight": [
            Entry(date(2026, 7, 9) + timedelta(days=i), round(83.4 - 0.1 * i, 1)) for i in range(14)
        ],
        "long-walk-leap-day": _random_walk(20260721, date(2024, 2, 1), 420, 84.0, gap_every=9),
        "noisy-year": _random_walk(7, date(2025, 7, 1), 390, 91.2, gap_every=0),
    }


def _entries_from_db(path: Path) -> tuple[list[Entry], list[Event]]:
    connection = sqlite3.connect(path)
    try:
        rows = connection.execute(
            "SELECT date, weight_kg, entry_ms FROM entries ORDER BY date DESC"
        )
        entries = [Entry(date.fromisoformat(d), kg, ms) for d, kg, ms in rows]
        events = [
            Event(ts=datetime.fromisoformat(ts), name=name, payload=json.loads(payload))
            for ts, name, payload in connection.execute(
                "SELECT ts, name, payload FROM events ORDER BY id"
            )
        ]
    finally:
        connection.close()
    return entries, events


# ------------------------------------------------------------------ projections


def _entry_wire(entry: Entry) -> dict[str, Any]:
    return {"day": entry.day.isoformat(), "weight_kg": entry.weight_kg, "entry_ms": entry.entry_ms}


def _axis_wire(values: list[float]) -> list[float] | None:
    axis = y_axis_range(values)
    return None if axis is None else [axis.lo_kg, axis.hi_kg]


def _windows(entries: list[Entry], picture: Picture, todays: list[date]) -> dict[str, Any]:
    newest_first = sorted(entries, key=lambda e: e.day, reverse=True)
    out: dict[str, Any] = {}
    for today in todays:
        per_scale: dict[str, Any] = {}
        for scale in TimeScale:
            raw = entries_in_window(newest_first, scale, today)
            trend = windowed_series(picture.series, scale, today)
            per_scale[scale.value] = {
                "raw_entries": [[e.day.isoformat(), e.weight_kg] for e in raw],
                "raw_y_range": _axis_wire([e.weight_kg for e in raw]),
                "trend_points": [[p.day.isoformat(), p.trend_kg] for p in trend],
                "trend_y_range": _axis_wire([p.trend_kg for p in trend]),
            }
        out[today.isoformat()] = per_scale
    return out


def record_golden(name: str, entries: list[Entry]) -> dict[str, Any]:
    picture = picture_of(entries)
    last_day = max(e.day for e in entries)
    todays = [last_day, last_day + timedelta(days=3), last_day + timedelta(days=40)]
    glance = picture.glance
    return {
        "name": name,
        "entries": [_entry_wire(e) for e in entries],
        "trend_by_day": {d.isoformat(): kg for d, kg in picture.trend_by_day.items()},
        "series": [[p.day.isoformat(), p.trend_kg] for p in picture.series],
        "glance": None
        if glance is None
        else {
            "trend_kg": glance.trend_kg,
            "rate_kg_per_week": glance.rate_kg_per_week,
            "quantized_rate": None
            if glance.rate_kg_per_week is None
            else quantize_rate(glance.rate_kg_per_week),
            "glyph": None
            if glance.rate_kg_per_week is None
            else rate_glyph(quantize_rate(glance.rate_kg_per_week)),
            "text": glance_display_text(glance),
        },
        "recent_head": [_entry_wire(e) for e in picture.recent_head],
        "recent_rows": [
            _entry_row_tuple(entry_row(e.day, e.weight_kg, picture.trend_by_day.get(e.day)))
            for e in picture.recent_head
        ],
        "record_weights": dict(picture.record_weights),
        "earliest_pickable_day": None
        if picture.earliest_pickable_day is None
        else picture.earliest_pickable_day.isoformat(),
        "windows": _windows(entries, picture, todays),
    }


def _entry_row_tuple(row: Any) -> list[str]:
    return [row.day_text, row.raw_text, row.trend_text]


# ------------------------------------------------------------------- validation

WEIGHT_INPUTS = [
    "82.4",
    "82",
    "82.40",
    "82.",
    "+82.4",
    "8.24E1",
    "1e2",
    "0082.4",
    " 82.4 ",
    "\t82.4\n",
    "30.0",
    "250.0",
    "29.9",
    "250.1",
    "824",
    "8.2",
    ".5",
    "-82.4",
    "81.234",
    "82.45",
    "82.450",
    "82.05",
    "100.0",
    "100",
    "1E2",
    "2.5e1",
    "25e0",
    "0.5e2",
    "250.00",
    "30",
    "eighty two",
    "82,4",
    "0x52",
    "Infinity",
    "NaN",
    "inf",
    "-inf",
    "nan",
    "",
    "   ",
    "82.4kg",
    "82 4",
    "8.2.4",
    "--82",
    "+-82",
    "e2",
    ".",
    "-",
    "+",
    "1e",
    "1e+",
    "1_2",
    "8_2.4",
    "٨٢.٤",
    "０.1",
    "82.4 ",
    "1e400",
    "0e5",
    "1e-400",
    "250.0001",
    "29.99999",
    "82.4000000000000000000000000000001",
]

DATE_INPUTS = [
    "2026-07-21",
    "2026-07-22",
    "2026-07-23",
    "2026-07-20",
    "2025-01-01",
    "2026-02-29",
    "2024-02-29",
    "2026-13-01",
    "2026-00-10",
    "2026-07-32",
    "2026-7-21",
    "20260721",
    "2026-W30-1",
    "2026-07-21T00:00:00",
    " 2026-07-21",
    "2026-07-21 ",
    "",
    "someday-soon",
    "9999-99-99",
    "<script>alert(1)</script>",
    "2030-01-01",
    "1970-01-01",
    "0001-01-01",
    "2026/07/21",
    "21-07-2026",
    "2026-07-21Z",
    "+2026-07-21",
    "2026-06-31",
    "2026-04-31",
]

DAY_FRAME_CLAIMS = [
    "2026-07-21",
    "2026-07-22",
    "2026-07-20",
    "2026-07-23",
    "2026-07-19",
    "2030-01-01",
    "1970-01-01",
    "garbled",
    "",
    "2026-02-30",
]


def _outcome(result: object) -> Any:
    if isinstance(result, Rejected):
        return {"reason": result.reason.value}
    if isinstance(result, date):
        return {"day": result.isoformat()}
    return {"kg": result}


def validation_golden() -> dict[str, Any]:
    today = date(2026, 7, 21)
    return {
        "today": today.isoformat(),
        "weights": [
            {"raw": raw, "outcome": _outcome(validate_weight(raw))} for raw in WEIGHT_INPUTS
        ],
        "dates": [
            {"raw": raw, "outcome": _outcome(validate_entry_date(raw, today))}
            for raw in DATE_INPUTS
        ],
        "day_frames": [
            {
                "claimed": claimed,
                "framed": None
                if (framed := bounded_day_frame(claimed, today)) is None
                else framed.isoformat(),
            }
            for claimed in DAY_FRAME_CLAIMS
        ],
        "backdated": [
            {
                "entry_day": d,
                "device_today": t,
                "backdated": is_backdated(date.fromisoformat(d), date.fromisoformat(t)),
            }
            for d, t in [
                ("2026-07-21", "2026-07-21"),
                ("2026-07-20", "2026-07-21"),
                ("2026-07-22", "2026-07-21"),
            ]
        ],
    }


# ------------------------------------------------------------- glance / axis / text

RATES = [
    0.0,
    -0.0,
    0.125,
    -0.075,
    0.025,
    -0.022938288467628354,
    0.3,
    -0.25,
    0.0749999,
    0.075,
    -0.125,
    0.175,
    0.225,
    -0.225,
    1.0,
    -1.0,
    0.049,
    0.051,
    0.2500000001,
    -0.2499999999,
]

AXIS_INPUTS = [
    [77.1, 77.3],
    [82.1, 77.2],
    [],
    [77.2],
    [76.0, 78.0],
    [77.0, 77.4, 76.9, 77.3, 77.1, 76.8, 77.2],
    [80.0, 82.0],
    [80.0, 82.5],
    [30.0, 250.0],
    [100.0],
    [99.75],
    [77.25, 77.25],
    [77.0, 79.0000001],
    [82.3, 82.3, 82.3],
    [60.0, 70.0, 65.0],
    [77.4999999999, 77.5],
    [82.08770624243355, 82.1],
]

FORMAT_NUMBERS = [
    0.125,
    82.375,
    2.675,
    0.375,
    82.4,
    82.08770624243355,
    0.15000000000000002,
    0.05,
    1.005,
    82.25,
    82.35,
    82.45,
    82.55,
    82.65,
    82.75,
    82.85,
    82.95,
    0.045,
    0.0,
    100.0,
    249.95,
    30.05,
    82.449999999999996,
    82.450000000000003,
]

DAY_LABELS = [
    "2026-07-21",
    "2026-07-24",
    "2026-07-19",
    "2026-01-01",
    "2026-12-31",
    "2024-02-29",
    "2026-03-01",
    "2025-09-01",
    "2026-11-30",
]


def glance_golden() -> dict[str, Any]:
    return {
        "quantized": [
            {"rate": r, "quantized": quantize_rate(r), "glyph": rate_glyph(quantize_rate(r))}
            for r in RATES
        ],
        "texts": [
            {"trend_kg": t, "rate": r, "text": glance_display_text(_Glance(t, r))}
            for t, r in [
                (82.3, -0.25),
                (82.0, 0.0),
                (82.34, None),
                (82.25, -0.0),
                (82.35, 0.3),
                (82.375, 0.125),
                (81.95, -0.022938288467628354),
                (82.449999999, 0.1),
            ]
        ],
    }


class _Glance:
    def __init__(self, trend_kg: float, rate: float | None) -> None:
        self.trend_kg = trend_kg
        self.rate_kg_per_week = rate


def axis_golden() -> list[dict[str, Any]]:
    return [{"values": values, "range": _axis_wire(values)} for values in AXIS_INPUTS]


def text_golden() -> dict[str, Any]:
    return {
        "fixed1": [{"x": x, "text": f"{x:.1f}"} for x in FORMAT_NUMBERS],
        "fixed2": [{"x": x, "text": f"{x:.2f}"} for x in FORMAT_NUMBERS],
        "day_labels": [{"day": d, "label": day_label(date.fromisoformat(d))} for d in DAY_LABELS],
        "confirmations": [
            {"day": d, "kg": kg, "text": Saved(date.fromisoformat(d), kg).confirmation}
            for d, kg in [
                ("2026-07-21", 82.4),
                ("2026-07-19", 82.6),
                ("2026-07-23", 82.1),
                ("2026-07-25", 82.0),
                ("2026-07-21", 30.0),
                ("2026-07-21", 250.0),
            ]
        ],
        "rows": [
            {
                "day": d,
                "kg": kg,
                "trend": t,
                "row": _entry_row_tuple(entry_row(date.fromisoformat(d), kg, t)),
            }
            for d, kg, t in [
                ("2026-07-24", 82.2, 82.43),
                ("2026-07-24", 82.2, None),
                ("2026-07-21", 82.4, 82.375),
                ("2026-07-21", 82.4, 82.08770624243355),
            ]
        ],
    }


# ------------------------------------------------------------------------ trail


def _ts(day: str, hour: int, minute: int = 45, micro: int = 0) -> datetime:
    return datetime.fromisoformat(f"{day}T{hour:02d}:{minute:02d}:00+00:00").replace(
        microsecond=micro
    )


def trail_events() -> list[Event]:
    saved = "entry.saved"
    return [
        Event(
            _ts("2026-07-10", 6),
            saved,
            {"date": "2026-07-10", "entry_ms": 3000, "backdated": False},
        ),
        Event(
            _ts("2026-07-14", 6),
            saved,
            {"date": "2026-07-14", "entry_ms": 4000, "backdated": False},
        ),
        Event(
            _ts("2026-07-15", 6),
            saved,
            {"date": "2026-07-15", "entry_ms": 2500, "backdated": False},
        ),
        Event(
            _ts("2026-07-16", 6),
            saved,
            {"date": "2026-07-16", "entry_ms": 9000, "backdated": False},
        ),
        Event(
            _ts("2026-07-17", 23, 59),
            saved,
            {"date": "2026-07-17", "entry_ms": 4200, "backdated": False},
        ),
        Event(
            _ts("2026-07-18", 0, 0, 1),
            saved,
            {"date": "2026-07-18", "entry_ms": 3100, "backdated": False},
        ),
        Event(
            _ts("2026-07-19", 6), saved, {"date": "2026-07-12", "entry_ms": None, "backdated": True}
        ),
        Event(_ts("2026-07-20", 6), saved, {"date": "2026-07-20", "entry_ms": 2200}),
        Event(
            _ts("2026-07-21", 6),
            saved,
            {"date": "2026-07-21", "entry_ms": None, "backdated": False},
        ),
        Event(
            _ts("2026-07-21", 7), saved, {"date": "2026-07-13", "entry_ms": None, "backdated": 1}
        ),
        Event(
            _ts("2026-07-22", 6),
            saved,
            {"date": "2026-07-22", "entry_ms": 5000, "backdated": False},
        ),
        Event(
            _ts("2026-07-23", 6, 45, 379954),
            saved,
            {"date": "2026-07-23", "entry_ms": "1700", "backdated": None},
        ),
        Event(_ts("2026-07-10", 7), "trend.view.opened", {}),
        Event(_ts("2026-07-15", 7), "trend.view.opened", {}),
        Event(_ts("2026-07-21", 7), "trend.view.opened", {}),
        Event(_ts("2026-07-14", 7), "trend.glance.shown", {}),
        Event(_ts("2026-07-15", 7), "trend.glance.shown", {}),
        Event(_ts("2026-07-21", 7), "trend.glance.shown", {}),
        Event(_ts("2026-07-14", 8), "home.graph.shown", {}),
        Event(_ts("2026-07-16", 8), "home.graph.shown", {}),
        Event(_ts("2026-07-21", 8), "home.graph.shown", {}),
        Event(_ts("2026-07-14", 9), "trend.study.opened", {}),
        Event(_ts("2026-07-20", 9), "trend.study.opened", {}),
        Event(
            _ts("2026-07-20", 9, 1),
            "trend.study.interaction",
            {"surface": "home", "control": "lens", "value": "raw"},
        ),
        Event(
            _ts("2026-07-21", 9, 1),
            "trend.study.interaction",
            {"surface": "history", "control": "scale", "value": "1Y"},
        ),
        Event(
            _ts("2026-07-21", 9, 2),
            "unknown.event",
            {"date": "2026-07-21", "entry_ms": 1, "backdated": True},
        ),
        Event(
            _ts("2026-07-24", 9, 2),
            saved,
            {"date": "2026-07-24", "entry_ms": 1234, "backdated": False},
        ),
    ]


def _event_wire(event: Event) -> dict[str, Any]:
    return {"ts": event.ts.isoformat(), "name": event.name, "payload": dict(event.payload)}


STUDY_BODIES: list[Any] = [
    {"surface": "home", "control": "lens", "value": "raw"},
    {"surface": "history", "control": "scale", "value": "ALL"},
    {"control": "lens", "value": "raw", "surface": "home"},
    {"surface": "home", "control": "lens", "value": "RAW"},
    {"surface": "home", "control": "lens"},
    {"surface": "home", "control": "lens", "value": "raw", "extra": 1},
    {"surface": "home", "control": "lens", "value": 1},
    {"surface": "home", "control": "window", "value": "1W"},
    {"surface": "door", "control": "lens", "value": "raw"},
    None,
    True,
    3,
    "lens",
    [],
    {},
    {"surface": None, "control": "lens", "value": "raw"},
]


def trail_golden() -> dict[str, Any]:
    events = trail_events()
    return {
        "events": [_event_wire(e) for e in events],
        "reports": [
            {"today": today, "report": kpi_report(events, date.fromisoformat(today))}
            for today in ["2026-07-21", "2026-07-24", "2026-07-15", "2026-08-30", "2026-07-01"]
        ],
        "speed_summaries": [
            {"samples": s, "summary": speed_summary(s)}
            for s in [
                [],
                [4200],
                [1, 3],
                [1, 2, 3, 4],
                [10, 20],
                [1, 2, 3],
                [2000, 3000, 10000],
                list(range(1, 11)),
                [5, 1, 4, 2, 3],
                [7000, 7000, 7000, 7000],
            ]
        ],
        "study_signals": [
            {"body": body, "signal": parse_study_signal(body)} for body in STUDY_BODIES
        ],
    }


# --------------------------------------------------------------------- writing


def _write(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, help="a SQLite record to add as a golden (slice 2)")
    parser.add_argument("--name", default="real-history", help="golden name for --db")
    parser.add_argument("--out", type=Path, default=OUT_DIR)
    args = parser.parse_args()

    for name, entries in synthetic_records().items():
        _write(args.out / "records" / f"{name}.json", record_golden(name, entries))
    _write(args.out / "validation.json", validation_golden())
    _write(args.out / "glance.json", glance_golden())
    _write(args.out / "axis.json", axis_golden())
    _write(args.out / "text.json", text_golden())
    _write(args.out / "trail.json", trail_golden())

    if args.db is not None:
        entries, events = _entries_from_db(args.db)
        golden = record_golden(args.name, entries)
        golden["kpi_reports"] = [
            {"today": today.isoformat(), "report": kpi_report(events, today)}
            for today in [max(e.day for e in entries), date.today()]
        ]
        golden["events"] = [_event_wire(e) for e in events]
        _write(args.out / "records" / f"{args.name}.json", golden)
    print(f"goldens written to {args.out}")


if __name__ == "__main__":
    main()
