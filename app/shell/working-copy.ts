// The working copy: the document held in IndexedDB as ONE value (ADR-016).
// It is the single source of truth on the device. Every change goes through
// `update`, a pure step read and written inside ONE transaction, so two
// changes never interleave: a save that lands while a sync runs is merged
// by the sync's own step, never written over. Read returns the empty
// document when nothing was ever written; a stored value that no longer
// parses as a document is treated as absent rather than crashing the
// morning (the person can still import a copy).
import { emptyDocument, parseDocument, type Document } from "../core/document";

const DB_NAME = "weight-tracker";
const STORE = "documents";
const KEY = "working-copy";
const PERSISTENCE_ASKED_KEY = "weight-tracker.persistence-asked";

export interface WorkingCopy {
  read(): Promise<Document>;
  /** Replace what is held by a pure step over it, atomically; returns what
   * is held afterwards. The step must not do I/O. */
  update(step: (held: Document) => Document): Promise<Document>;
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

function documentOf(stored: unknown): Document {
  const parsed = parseDocument(stored);
  return parsed.ok ? parsed.document : emptyDocument();
}

export const indexedDbWorkingCopy: WorkingCopy = {
  async read() {
    const db = await openDatabase();
    try {
      return documentOf(await requestToPromise(db.transaction(STORE, "readonly").objectStore(STORE).get(KEY)));
    } finally {
      db.close();
    }
  },
  async update(step) {
    const db = await openDatabase();
    try {
      return await new Promise<Document>((resolve, reject) => {
        const transaction = db.transaction(STORE, "readwrite");
        const store = transaction.objectStore(STORE);
        const read = store.get(KEY);
        let next: Document | undefined;
        let failure: unknown;
        read.onsuccess = () => {
          try {
            next = step(documentOf(read.result));
            store.put(JSON.parse(JSON.stringify(next)), KEY);
          } catch (thrown) {
            failure = thrown;
            transaction.abort();
          }
        };
        transaction.oncomplete = () => resolve(next!);
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(failure ?? transaction.error);
      });
    } finally {
      db.close();
    }
  },
};

/** Ask the browser, once per browser, to keep the working copy out of
 * eviction: on the first save made here, whatever the record held before
 * it (an import is not a save). Best effort: a refusal is reported, never
 * thrown, and never blocks a save. */
export async function requestPersistentStorageOnce(): Promise<boolean> {
  try {
    if (localStorage.getItem(PERSISTENCE_ASKED_KEY) !== null) return false;
    localStorage.setItem(PERSISTENCE_ASKED_KEY, "asked");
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
