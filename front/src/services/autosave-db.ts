import type { Asset, Page } from "@/editor/types";

/**
 * Where the work in progress is kept between two runs of the app: one
 * IndexedDB database with the original image of every asset, written once
 * each (they are large and never change), and one small record for the
 * document, written often.
 *
 * Nothing here ever rejects or throws: autosave is a safety net, and a
 * storage that is full or missing must not break editing. Every method
 * answers with a result the caller can look at or ignore.
 */

const DB_NAME = "a4photos";
const DB_VERSION = 1;
const ASSETS = "assets";
const DOCUMENT = "document";
/** The document store holds one record, under this key. */
const DOCUMENT_KEY = "current";
/** How long another connection is given to let an upgrade through. */
const BLOCKED_TIMEOUT_MS = 3000;

export interface AutosaveDocument {
  version: 1;
  /** Plain objects (no Vue proxies: they do not clone). */
  pages: Page[];
  currentPageIndex: number;
  /** Asset ids, in tray order. */
  tray: string[];
  /** Removed from the tray, kept for undo. */
  hidden: string[];
  /** `ref` is a ProjectFileRef or null; it is stored as it is, unread. */
  file: { name: string; ref: unknown } | null;
  dirty: boolean;
  /** Date.now() */
  savedAt: number;
}

export type AutosaveFailure = "unavailable" | "blocked" | "quota" | "failed";

export type AutosaveResult<T = void> =
  | { ok: true; value: T }
  | { ok: false; reason: AutosaveFailure };

export interface AutosaveDb {
  /** null when nothing was ever saved. Assets in no particular order. */
  load(): Promise<
    AutosaveResult<{ document: AutosaveDocument; assets: Asset[] } | null>
  >;
  putAsset(asset: Asset): Promise<AutosaveResult>;
  deleteAssets(ids: readonly string[]): Promise<AutosaveResult>;
  putDocument(document: AutosaveDocument): Promise<AutosaveResult>;
  /** One transaction: both stores cleared, then everything written. */
  replaceAll(
    document: AutosaveDocument,
    assets: readonly Asset[]
  ): Promise<AutosaveResult>;
  clear(): Promise<AutosaveResult>;
  /** navigator.storage.persist(), asked once per instance; false where it is not there. */
  requestPersistence(): Promise<boolean>;
}

export interface AutosaveDbOptions {
  /** Defaults to the `indexedDB` of the page, looked up at the first use. */
  factory?: IDBFactory;
  name?: string;
  /** For tests: the wait after `blocked`, 3 s otherwise. */
  blockedTimeoutMs?: number;
}

function failure(reason: AutosaveFailure): {
  ok: false;
  reason: AutosaveFailure;
} {
  return { ok: false, reason };
}

function errorName(error: unknown): string {
  if (typeof error !== "object" || error === null) return "";
  const name = (error as { name?: unknown }).name;
  return typeof name === "string" ? name : "";
}

function failureOf(error: unknown): AutosaveFailure {
  return errorName(error) === "QuotaExceededError" ? "quota" : "failed";
}

/**
 * Creates what a database older than `oldVersion` lacks. A later version
 * adds its step below; the steps before it stay, for a database that skips
 * versions.
 */
function upgrade(db: IDBDatabase, oldVersion: number): void {
  if (oldVersion < 1) {
    db.createObjectStore(ASSETS, { keyPath: "id" });
    db.createObjectStore(DOCUMENT);
  }
}

/**
 * What is stored for an asset: a fresh plain object, since the one given
 * may be a reactive proxy, which the structured clone refuses.
 */
function assetRecord(asset: Asset): Asset {
  const record: Asset = {
    id: asset.id,
    blob: asset.blob,
    width: asset.width,
    height: asset.height,
    name: asset.name,
    source: asset.source
  };
  if (asset.sourceId !== undefined) record.sourceId = asset.sourceId;
  return record;
}

function isAutosaveDocument(value: unknown): value is AutosaveDocument {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { version?: unknown }).version === 1
  );
}

type StoreName = typeof ASSETS | typeof DOCUMENT;

/**
 * Queues the requests of one transaction and returns what reads the answer
 * once the transaction has completed.
 */
type Work<T> = (transaction: IDBTransaction) => () => T;

export function createAutosaveDb(options: AutosaveDbOptions = {}): AutosaveDb {
  const name = options.name ?? DB_NAME;
  const blockedTimeoutMs = options.blockedTimeoutMs ?? BLOCKED_TIMEOUT_MS;

  let connection: IDBDatabase | null = null;
  let persistence: Promise<boolean> | null = null;
  /**
   * Every call waits for the one before it. The order of the calls is then
   * the order of the writes whatever happens in between (a slow open, a
   * connection that has to be opened again): a document record never lands
   * before the asset written just ahead of it, nor after a later record.
   */
  let tail: Promise<unknown> = Promise.resolve();

  function forget(db: IDBDatabase): void {
    if (connection === db) connection = null;
  }

  function adopt(db: IDBDatabase): void {
    // Another tab (or a newer build in it) wants to upgrade: step aside,
    // the next call opens again.
    db.onversionchange = () => {
      db.close();
      forget(db);
    };
    // The browser closed it by itself (storage cleared, disk error).
    db.onclose = () => forget(db);
    connection = db;
  }

  function open(): Promise<AutosaveResult<IDBDatabase>> {
    if (connection) return Promise.resolve({ ok: true, value: connection });
    return new Promise(resolve => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const settle = (result: AutosaveResult<IDBDatabase>): void => {
        if (timer !== null) clearTimeout(timer);
        timer = null;
        if (settled) return;
        settled = true;
        resolve(result);
      };

      let request: IDBOpenDBRequest;
      try {
        // Reading `indexedDB` itself throws where storage is forbidden.
        const factory =
          options.factory ??
          (globalThis as { indexedDB?: IDBFactory }).indexedDB;
        if (!factory) {
          settle(failure("unavailable"));
          return;
        }
        request = factory.open(name, DB_VERSION);
      } catch {
        settle(failure("unavailable"));
        return;
      }

      request.onupgradeneeded = event => {
        // A throw here aborts the upgrade, and the open ends in `onerror`.
        upgrade(request.result, event.oldVersion);
      };
      request.onblocked = () => {
        if (settled || timer !== null) return;
        timer = setTimeout(() => {
          timer = null;
          settle(failure("blocked"));
        }, blockedTimeoutMs);
      };
      request.onerror = event => {
        // Handled here: it must not also reach window.onerror.
        event.preventDefault?.();
        // The storage exists and did not open (a newer build upgraded it,
        // or it is broken): not "unavailable", which says that the device
        // keeps nothing. What an earlier run kept may still be in it.
        settle(failure("failed"));
      };
      request.onsuccess = () => {
        const db = request.result;
        if (settled) {
          // It came after the caller was told "blocked". Kept for the next
          // call unless that one has opened its own already.
          if (connection) db.close();
          else adopt(db);
          return;
        }
        adopt(db);
        settle({ ok: true, value: db });
      };
    });
  }

  function transact<T>(
    db: IDBDatabase,
    stores: StoreName[],
    mode: IDBTransactionMode,
    work: Work<T>
  ): Promise<AutosaveResult<T>> {
    return new Promise(resolve => {
      let transaction: IDBTransaction;
      try {
        transaction = db.transaction(stores, mode);
      } catch (error) {
        // The connection is closing or closed: the next call opens again.
        forget(db);
        resolve(failure(failureOf(error)));
        return;
      }

      let settled = false;
      /** The request error that led to the abort, where there was one. */
      let requestError: unknown = null;
      const settle = (result: AutosaveResult<T>): void => {
        if (settled) return;
        settled = true;
        resolve(result);
      };
      const fail = (): void => {
        const error: unknown = transaction.error ?? requestError;
        settle(failure(failureOf(error)));
      };

      let read: () => T;
      // A write counts once it is committed, not when its request succeeds:
      // the quota is often checked at commit only.
      transaction.oncomplete = () => {
        try {
          settle({ ok: true, value: read() });
        } catch (error) {
          settle(failure(failureOf(error)));
        }
      };
      transaction.onabort = fail;
      transaction.onerror = event => {
        requestError ??= (event.target as IDBRequest | null)?.error ?? null;
      };

      try {
        read = work(transaction);
      } catch (error) {
        // Thrown at once by a request: a value that does not clone
        // (DataCloneError), a key that is not one.
        settle(failure(failureOf(error)));
        try {
          transaction.abort();
        } catch {
          // Already finished.
        }
      }
    });
  }

  /** Runs `work` in a transaction of its own, after the calls made before. */
  function run<T>(
    stores: StoreName[],
    mode: IDBTransactionMode,
    work: Work<T>
  ): Promise<AutosaveResult<T>> {
    const attempt = async (): Promise<AutosaveResult<T>> => {
      try {
        const opened = await open();
        if (!opened.ok) return opened;
        return await transact(opened.value, stores, mode, work);
      } catch {
        return failure("failed");
      }
    };
    const result = tail.then(attempt);
    tail = result;
    return result;
  }

  const done = (): (() => void) => () => undefined;

  return {
    load() {
      return run([ASSETS, DOCUMENT], "readonly", transaction => {
        const document = transaction.objectStore(DOCUMENT).get(DOCUMENT_KEY);
        const assets = transaction.objectStore(ASSETS).getAll();
        return () => {
          const record: unknown = document.result;
          if (!isAutosaveDocument(record)) return null;
          return { document: record, assets: assets.result as Asset[] };
        };
      });
    },

    putAsset(asset) {
      return run([ASSETS], "readwrite", transaction => {
        transaction.objectStore(ASSETS).put(assetRecord(asset));
        return done();
      });
    },

    deleteAssets(ids) {
      // Copied now: the caller may change its list before the turn comes.
      const keys = [...ids];
      return run([ASSETS], "readwrite", transaction => {
        const store = transaction.objectStore(ASSETS);
        for (const id of keys) store.delete(id);
        return done();
      });
    },

    putDocument(document) {
      return run([DOCUMENT], "readwrite", transaction => {
        transaction.objectStore(DOCUMENT).put(document, DOCUMENT_KEY);
        return done();
      });
    },

    replaceAll(document, assets) {
      const records = assets.map(assetRecord);
      return run([ASSETS, DOCUMENT], "readwrite", transaction => {
        const assetStore = transaction.objectStore(ASSETS);
        const documentStore = transaction.objectStore(DOCUMENT);
        assetStore.clear();
        documentStore.clear();
        for (const record of records) assetStore.put(record);
        documentStore.put(document, DOCUMENT_KEY);
        return done();
      });
    },

    clear() {
      return run([ASSETS, DOCUMENT], "readwrite", transaction => {
        transaction.objectStore(ASSETS).clear();
        transaction.objectStore(DOCUMENT).clear();
        return done();
      });
    },

    requestPersistence() {
      persistence ??= (async () => {
        try {
          const storage = (
            globalThis as { navigator?: { storage?: StorageManager } }
          ).navigator?.storage;
          if (typeof storage?.persist !== "function") return false;
          return (await storage.persist()) === true;
        } catch {
          return false;
        }
      })();
      return persistence;
    }
  };
}

/** The store of the app; the database opens at the first call. */
export const autosaveDb: AutosaveDb = createAutosaveDb();
