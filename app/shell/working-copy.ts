// The working copy: the document held in IndexedDB as ONE value (ADR-016).
// Read returns the empty document when nothing was ever written; a stored
// value that no longer parses as a document is treated as absent rather than
// crashing the morning (the person can still import a copy).
import { emptyDocument, parseDocument, type Document } from "../core/document";

const DB_NAME = "weight-tracker";
const STORE = "documents";
const KEY = "working-copy";

export interface WorkingCopy {
  read(): Promise<Document>;
  write(document: Document): Promise<void>;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export const indexedDbWorkingCopy: WorkingCopy = {
  async read() {
    const db = await openDatabase();
    try {
      const stored = await requestToPromise(db.transaction(STORE, "readonly").objectStore(STORE).get(KEY));
      const parsed = parseDocument(stored);
      return parsed.ok ? parsed.document : emptyDocument();
    } finally {
      db.close();
    }
  },
  async write(document) {
    const db = await openDatabase();
    try {
      const transaction = db.transaction(STORE, "readwrite");
      transaction.objectStore(STORE).put(JSON.parse(JSON.stringify(document)), KEY);
      await new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      db.close();
    }
  },
};

/** Ask the browser to keep the working copy out of eviction. Best effort: a
 * refusal is reported, never thrown, and never blocks a save. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (!("storage" in navigator) || typeof navigator.storage.persist !== "function") return false;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function isStoragePersisted(): Promise<boolean> {
  try {
    if (!("storage" in navigator) || typeof navigator.storage.persisted !== "function") return false;
    return await navigator.storage.persisted();
  } catch {
    return false;
  }
}
