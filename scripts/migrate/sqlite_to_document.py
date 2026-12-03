"""The owner's one-off migration (ADR-016, slice 2): the hosted SQLite record and
trail, written as ONE document at format version 1.

    uv run python scripts/migrate/sqlite_to_document.py /path/to/weight.db owner-document.json

Reads ``entries`` and ``events`` as the hosted shell stored them
(src/weight_tracker/shell/entry_store.py). Entries are keyed by day with
``saved_at`` taken from ``logged_at``; a NULL ``logged_at`` (early rows) falls
back to the first instant of that day in UTC, ``<day>T00:00:00+00:00``: a
deterministic stamp that any later save of the day on any device beats.
A stamp without a UTC offset is pinned to ``+00:00`` (the hosted clock was
UTC) so the TypeScript merge never reads it as local time. Events travel as
stored, in trail order. Standard library only; the Python core is not needed.
See docs/ops/owner-migration.md for the whole procedure.
"""

from __future__ import annotations

import argparse
import json
import sqlite3
from datetime import datetime
from pathlib import Path
from typing import Any

FORMAT_VERSION = 1


def _utc_stamp(stamp: str) -> str:
    """The stamp as stored when it carries an offset; pinned to +00:00 otherwise."""
    parsed = datetime.fromisoformat(stamp)
    return stamp if parsed.tzinfo is not None else f"{stamp}+00:00"


def _saved_at(day: str, logged_at: str | None) -> str:
    return f"{day}T00:00:00+00:00" if logged_at is None else _utc_stamp(logged_at)


def document_from(db_path: Path) -> dict[str, Any]:
    connection = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    try:
        entries = [
            {
                "day": day,
                "weight_kg": weight_kg,
                "saved_at": _saved_at(day, logged_at),
                "entry_ms": entry_ms,
            }
            for day, weight_kg, logged_at, entry_ms in connection.execute(
                "SELECT date, weight_kg, logged_at, entry_ms FROM entries ORDER BY date"
            )
        ]
        events = [
            {"ts": _utc_stamp(ts), "name": name, "payload": json.loads(payload)}
            for ts, name, payload in connection.execute(
                "SELECT ts, name, payload FROM events ORDER BY id"
            )
        ]
    finally:
        connection.close()
    return {"format_version": FORMAT_VERSION, "entries": entries, "events": events}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("db", type=Path, help="the hosted weight.db (with its -wal beside it)")
    parser.add_argument("out", type=Path, help="where to write the document (JSON)")
    args = parser.parse_args()
    document = document_from(args.db)
    args.out.write_text(json.dumps(document, indent=1) + "\n")
    print(
        f"wrote {args.out}: {len(document['entries'])} entries, "
        f"{len(document['events'])} events, format version {FORMAT_VERSION}"
    )


if __name__ == "__main__":
    main()
