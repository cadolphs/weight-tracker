// The one entries-table grammar both surfaces render: Date | Raw (kg) |
// Trend (kg), display-only rows, `kg` stated once per column heading.
import { compareDays } from "../core/days";
import type { Picture } from "../core/picture";
import type { Entry } from "../core/types";
import { ENTRY_COLUMN_HEADINGS, entryRow } from "./views";

export function entriesTable(id: string, label: string, entries: readonly Entry[], picture: Picture): HTMLTableElement {
  const table = document.createElement("table");
  table.id = id;
  table.setAttribute("aria-label", label);
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  for (const heading of ENTRY_COLUMN_HEADINGS) {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.textContent = heading;
    headRow.appendChild(cell);
  }
  head.appendChild(headRow);
  const body = document.createElement("tbody");
  for (const entry of entries) {
    const row = document.createElement("tr");
    for (const text of entryRow(entry.day, entry.weight_kg, picture.trend_by_day.get(entry.day))) {
      const cell = document.createElement("td");
      cell.textContent = text;
      row.appendChild(cell);
    }
    body.appendChild(row);
  }
  table.append(head, body);
  return table;
}

export function newestFirst(entries: readonly Entry[]): Entry[] {
  return [...entries].sort((a, b) => compareDays(b.day, a.day));
}
