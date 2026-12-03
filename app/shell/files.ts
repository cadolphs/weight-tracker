// The document as a file: export hands the working copy to the person as a
// download; import reads a file they chose. Nothing here judges the content --
// the pure parser and merge do (ADR-016 escape hatch).
import type { Document } from "../core/document";
import type { IsoDay } from "../core/days";

export function exportFileName(today: IsoDay): string {
  return `weight-tracker-${today}.json`;
}

export function documentAsJson(document: Document): string {
  return JSON.stringify(document, null, 1) + "\n";
}

export function downloadDocument(document: Document, today: IsoDay): void {
  const blob = new Blob([documentAsJson(document)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement("a");
  link.href = url;
  link.download = exportFileName(today);
  window.document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The chosen file's text parsed as JSON, or null when it is not JSON at all. */
export async function readJsonFile(file: File): Promise<unknown | null> {
  try {
    return JSON.parse(await file.text()) as unknown;
  } catch {
    return null;
  }
}
