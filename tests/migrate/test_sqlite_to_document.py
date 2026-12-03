"""The owner's one-off migration (ADR-016, slice 2): hosted SQLite -> one document."""

from __future__ import annotations

import importlib.util
import json
import sqlite3
import subprocess
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "migrate" / "sqlite_to_document.py"


def _load_script():
    spec = importlib.util.spec_from_file_location("sqlite_to_document", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


def _hosted_db(path: Path) -> None:
    """The hosted schema exactly as entry_store.py creates it, with historical quirks."""
    connection = sqlite3.connect(path)
    connection.executescript(
        """
        CREATE TABLE entries (
            date TEXT PRIMARY KEY, weight_kg REAL NOT NULL, logged_at TEXT, entry_ms INTEGER
        );
        CREATE TABLE events (
            id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, name TEXT NOT NULL,
            payload TEXT NOT NULL
        );
        CREATE TABLE schema_version (version INTEGER PRIMARY KEY, applied_ts TEXT NOT NULL);
        CREATE TABLE probe_sentinel (token TEXT NOT NULL);
        INSERT INTO schema_version VALUES (1, '2026-07-21T06:00:00+00:00');
        INSERT INTO probe_sentinel VALUES ('ignored');
        """
    )
    connection.executemany(
        "INSERT INTO entries VALUES (?, ?, ?, ?)",
        [
            ("2026-07-23", 82.4, "2026-07-23T06:45:00.123456+00:00", 4200),
            ("2026-07-21", 82.6, None, None),
            ("2026-07-22", 82.1, "2026-07-25T19:02:00+00:00", None),
        ],
    )
    connection.executemany(
        "INSERT INTO events VALUES (?, ?, ?, ?)",
        [
            (
                1,
                "2026-07-21T06:45:00+00:00",
                "entry.saved",
                '{"date": "2026-07-21", "entry_ms": null}',
            ),
            (
                2,
                "2026-07-23T06:45:00.123456+00:00",
                "entry.saved",
                '{"date": "2026-07-23", "entry_ms": 4200, "backdated": false}',
            ),
            (3, "2026-07-23T06:45:01+00:00", "trend.view.opened", "{}"),
            (
                4,
                "2026-07-24T07:00:00+00:00",
                "trend.study.interaction",
                '{"surface": "home", "control": "scale", "value": "1M"}',
            ),
        ],
    )
    connection.commit()
    connection.close()


@pytest.fixture
def hosted_db(tmp_path: Path) -> Path:
    path = tmp_path / "weight.db"
    _hosted_db(path)
    return path


def test_entries_are_keyed_by_day_with_saved_at_from_logged_at(hosted_db: Path) -> None:
    document = _load_script().document_from(hosted_db)
    assert document["format_version"] == 1
    assert [e["day"] for e in document["entries"]] == ["2026-07-21", "2026-07-22", "2026-07-23"]
    assert document["entries"][2] == {
        "day": "2026-07-23",
        "weight_kg": 82.4,
        "saved_at": "2026-07-23T06:45:00.123456+00:00",
        "entry_ms": 4200,
    }
    assert document["entries"][1]["saved_at"] == "2026-07-25T19:02:00+00:00"
    assert document["entries"][1]["entry_ms"] is None


def test_a_null_logged_at_falls_back_to_the_day_s_first_instant(hosted_db: Path) -> None:
    """Deterministic, and earlier than any save of that day a device can make."""
    document = _load_script().document_from(hosted_db)
    assert document["entries"][0]["saved_at"] == "2026-07-21T00:00:00+00:00"


def test_events_are_carried_as_stored_in_trail_order(hosted_db: Path) -> None:
    document = _load_script().document_from(hosted_db)
    assert [e["name"] for e in document["events"]] == [
        "entry.saved",
        "entry.saved",
        "trend.view.opened",
        "trend.study.interaction",
    ]
    assert document["events"][0]["payload"] == {"date": "2026-07-21", "entry_ms": None}
    study = {"surface": "home", "control": "scale", "value": "1M"}
    assert document["events"][3]["payload"] == study
    assert document["events"][1]["ts"] == "2026-07-23T06:45:00.123456+00:00"


def test_a_naive_stamp_is_pinned_to_utc(tmp_path: Path) -> None:
    path = tmp_path / "weight.db"
    _hosted_db(path)
    connection = sqlite3.connect(path)
    connection.execute(
        "UPDATE entries SET logged_at = '2026-07-23T06:45:00' WHERE date = '2026-07-23'"
    )
    connection.execute("UPDATE events SET ts = '2026-07-23T06:45:01' WHERE id = 3")
    connection.commit()
    connection.close()
    document = _load_script().document_from(path)
    assert document["entries"][2]["saved_at"] == "2026-07-23T06:45:00+00:00"
    assert document["events"][2]["ts"] == "2026-07-23T06:45:01+00:00"


def test_the_command_writes_the_document_file(hosted_db: Path, tmp_path: Path) -> None:
    out = tmp_path / "owner.json"
    completed = subprocess.run(
        [sys.executable, str(SCRIPT), str(hosted_db), str(out)],
        capture_output=True,
        text=True,
        check=False,
    )
    assert completed.returncode == 0, completed.stderr
    written = json.loads(out.read_text())
    assert written["format_version"] == 1
    assert len(written["entries"]) == 3
    assert len(written["events"]) == 4
    assert "3 entries" in completed.stdout and "4 events" in completed.stdout
