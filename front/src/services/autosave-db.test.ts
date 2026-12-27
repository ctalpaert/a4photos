import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Asset, Page } from "@/editor/types";

import {
  autosaveDb,
  createAutosaveDb,
  type AutosaveDocument,
  type AutosaveResult
} from "./autosave-db";

const NAME = "a4photos";

function asset(id: string, content = `bytes of ${id}`): Asset {
  return {
    id,
    blob: new Blob([content], { type: "image/jpeg" }),
    width: 4000,
    height: 3000,
    name: `${id}.jpg`,
    source: "device"
  };
}

function page(id: string, assetId?: string): Page {
  return {
    id,
    orientation: "portrait",
    items: assetId
      ? [
          {
            id: `item-${id}`,
            type: "photo",
            assetId,
            x: 100,
            y: 100,
            width: 80,
            height: 60,
            rotation: 0,
            crop: { x: 0, y: 0, width: 4000, height: 3000 }
          }
        ]
      : []
  };
}

function document(patch: Partial<AutosaveDocument> = {}): AutosaveDocument {
  return {
    version: 1,
    pages: [page("p1")],
    currentPageIndex: 0,
    tray: [],
    hidden: [],
    file: null,
    dirty: false,
    savedAt: 1,
    ...patch
  };
}

function value<T>(result: AutosaveResult<T>): T {
  if (!result.ok) throw new Error(`autosave failed: ${result.reason}`);
  return result.value;
}

function rawOpen(factory: IDBFactory, version?: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(NAME, version);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error as Error);
  });
}

function deleteDatabase(factory: IDBFactory): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = factory.deleteDatabase(NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error as Error);
  });
}

/**
 * A factory that hands every transaction of the databases it opens to
 * `onTransaction`, before the code under test sees it.
 */
function watched(
  factory: IDBFactory,
  onTransaction: (transaction: IDBTransaction, stores: string[]) => void
): IDBFactory {
  const open = (name: string, version?: number): IDBOpenDBRequest => {
    const request = factory.open(name, version);
    // Added before the caller sets `onsuccess`: it runs first.
    request.addEventListener("success", () => {
      const db = request.result;
      const transaction = db.transaction.bind(db);
      db.transaction = (stores, mode, options) => {
        const made = transaction(stores, mode, options);
        onTransaction(made, [stores].flat() as string[]);
        return made;
      };
    });
    return request;
  };
  return { open } as unknown as IDBFactory;
}

/** Aborts a transaction as the browser does when it gives up on it. */
function abortWith(transaction: IDBTransaction, error: DOMException): void {
  Object.defineProperty(transaction, "error", { get: () => error });
  queueMicrotask(() => transaction.abort());
}

/** An open request that the test settles by hand. */
interface ManualOpen {
  factory: IDBFactory;
  opens: number;
  blocked(): void;
  succeed(db: IDBDatabase): void;
  fail(): void;
}

function manualOpen(): ManualOpen {
  let request: {
    result?: IDBDatabase;
    onblocked?: () => void;
    onsuccess?: () => void;
    onerror?: (event: { preventDefault(): void }) => void;
  } = {};
  const manual: ManualOpen = {
    factory: {
      open: () => {
        manual.opens += 1;
        request = {};
        return request;
      }
    } as unknown as IDBFactory,
    opens: 0,
    blocked: () => request.onblocked?.(),
    succeed: db => {
      request.result = db;
      request.onsuccess?.();
    },
    fail: () => request.onerror?.({ preventDefault: () => undefined })
  };
  return manual;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("opening", () => {
  it("creates both stores the first time and has nothing to load", async () => {
    const factory = new IDBFactory();
    const db = createAutosaveDb({ factory });

    expect(await db.load()).toEqual({ ok: true, value: null });

    const raw = await rawOpen(factory);
    expect(raw.version).toBe(1);
    expect([...raw.objectStoreNames].sort()).toEqual(["assets", "document"]);
    const transaction = raw.transaction(["assets", "document"]);
    expect(transaction.objectStore("assets").keyPath).toBe("id");
    expect(transaction.objectStore("document").keyPath).toBeNull();
    raw.close();
  });

  it("opens nothing until the first call", () => {
    const open = vi.fn();
    createAutosaveDb({ factory: { open } as unknown as IDBFactory });
    expect(open).not.toHaveBeenCalled();
  });

  it("uses the name it is given", async () => {
    const factory = new IDBFactory();
    await createAutosaveDb({ factory, name: "other" }).putDocument(document());

    expect(value(await createAutosaveDb({ factory }).load())).toBeNull();
    expect(
      value(await createAutosaveDb({ factory, name: "other" }).load())
    ).not.toBeNull();
  });

  it("keeps what an earlier run wrote: the upgrade runs once", async () => {
    const factory = new IDBFactory();
    const first = createAutosaveDb({ factory });
    await first.putAsset(asset("a1"));
    await first.putDocument(document({ tray: ["a1"] }));

    const second = createAutosaveDb({ factory });
    const loaded = value(await second.load());
    expect(loaded?.document.tray).toEqual(["a1"]);
    expect(loaded?.assets.map(a => a.id)).toEqual(["a1"]);
  });

  it("fails, on a storage that exists, when a newer build has upgraded the database", async () => {
    const factory = new IDBFactory();
    (await rawOpen(factory, 2)).close();
    const db = createAutosaveDb({ factory });

    // Not "unavailable": what the newer build kept is still there.
    expect(await db.load()).toEqual({ ok: false, reason: "failed" });
    expect(await db.putDocument(document())).toEqual({
      ok: false,
      reason: "failed"
    });
  });

  it("is unavailable where there is no indexedDB", async () => {
    // Node has none: this is the store of the app itself.
    expect(await autosaveDb.load()).toEqual({
      ok: false,
      reason: "unavailable"
    });
    expect(await autosaveDb.putAsset(asset("a1"))).toEqual({
      ok: false,
      reason: "unavailable"
    });
  });

  it("is unavailable when reading indexedDB throws", async () => {
    Object.defineProperty(globalThis, "indexedDB", {
      configurable: true,
      get: () => {
        throw new DOMException("denied", "SecurityError");
      }
    });
    try {
      expect(await createAutosaveDb().clear()).toEqual({
        ok: false,
        reason: "unavailable"
      });
    } finally {
      delete (globalThis as { indexedDB?: unknown }).indexedDB;
    }
  });

  it("fails when the open request fails", async () => {
    const manual = manualOpen();
    const db = createAutosaveDb({ factory: manual.factory });
    const loading = db.load();
    await vi.waitFor(() => expect(manual.opens).toBe(1));
    manual.fail();
    expect(await loading).toEqual({ ok: false, reason: "failed" });
  });

  it("tries to open again at the next call after a failure", async () => {
    const real = new IDBFactory();
    let failing = true;
    const factory = {
      open: (name: string, version?: number) => {
        if (failing) throw new DOMException("no", "UnknownError");
        return real.open(name, version);
      }
    } as unknown as IDBFactory;
    const db = createAutosaveDb({ factory });

    expect(await db.putDocument(document())).toEqual({
      ok: false,
      reason: "unavailable"
    });
    failing = false;
    expect(await db.putDocument(document({ savedAt: 2 }))).toEqual({
      ok: true,
      value: undefined
    });
    expect(value(await db.load())?.document.savedAt).toBe(2);
  });

  it("gives up as blocked when the open stays blocked", async () => {
    const manual = manualOpen();
    const db = createAutosaveDb({
      factory: manual.factory,
      blockedTimeoutMs: 20
    });
    const loading = db.load();
    await vi.waitFor(() => expect(manual.opens).toBe(1));
    manual.blocked();
    expect(await loading).toEqual({ ok: false, reason: "blocked" });
  });

  it("goes on when a blocked open succeeds in time", async () => {
    const real = await rawOpen(new IDBFactory(), 1);
    const manual = manualOpen();
    const db = createAutosaveDb({
      factory: manual.factory,
      blockedTimeoutMs: 20
    });
    const loading = db.load();
    await vi.waitFor(() => expect(manual.opens).toBe(1));
    manual.blocked();
    // The stores are missing in this hand-made database, so the read fails,
    // but not as "blocked": the open went through.
    manual.succeed(real);
    expect(await loading).toEqual({ ok: false, reason: "failed" });
    await new Promise(resolve => setTimeout(resolve, 40));
  });

  it("keeps a connection that arrives after the wait for the next call", async () => {
    const factory = new IDBFactory();
    await createAutosaveDb({ factory }).putDocument(document({ savedAt: 7 }));
    const late = await rawOpen(factory);

    const manual = manualOpen();
    const db = createAutosaveDb({
      factory: manual.factory,
      blockedTimeoutMs: 5
    });
    const loading = db.load();
    await vi.waitFor(() => expect(manual.opens).toBe(1));
    manual.blocked();
    expect(await loading).toEqual({ ok: false, reason: "blocked" });

    manual.succeed(late);
    expect(value(await db.load())?.document.savedAt).toBe(7);
    expect(manual.opens).toBe(1);
  });

  it("opens again after another connection asked it to step aside", async () => {
    const factory = new IDBFactory();
    const db = createAutosaveDb({ factory });
    await db.putDocument(document());

    // Deleting needs every connection closed: it only ends if ours obeys.
    await deleteDatabase(factory);

    expect(await db.load()).toEqual({ ok: true, value: null });
    expect(await db.putDocument(document({ savedAt: 3 }))).toEqual({
      ok: true,
      value: undefined
    });
    expect(value(await db.load())?.document.savedAt).toBe(3);
  });
});

describe("assets", () => {
  it("stores the image bytes and gives them back", async () => {
    const db = createAutosaveDb({ factory: new IDBFactory() });
    const stored: Asset = { ...asset("g1", "google bytes"), source: "google" };
    stored.sourceId = "media-item-1";

    expect(await db.putAsset(asset("a1"))).toEqual({
      ok: true,
      value: undefined
    });
    await db.putAsset(stored);
    await db.putDocument(document());

    const assets = value(await db.load())?.assets ?? [];
    const byId = new Map(assets.map(a => [a.id, a]));
    expect([...byId.keys()].sort()).toEqual(["a1", "g1"]);

    const a1 = byId.get("a1");
    expect(a1).toMatchObject({
      width: 4000,
      height: 3000,
      name: "a1.jpg",
      source: "device"
    });
    expect(a1 && "sourceId" in a1).toBe(false);
    expect(a1?.blob).toBeInstanceOf(Blob);
    expect(a1?.blob.type).toBe("image/jpeg");
    expect(await a1?.blob.text()).toBe("bytes of a1");

    const g1 = byId.get("g1");
    expect(g1?.sourceId).toBe("media-item-1");
    expect(await g1?.blob.text()).toBe("google bytes");
  });

  it("stores the known fields only, read through a proxy if need be", async () => {
    const db = createAutosaveDb({ factory: new IDBFactory() });
    // A Proxy does not clone; a Vue reactive object is one.
    const proxied = new Proxy(
      { ...asset("a1"), extra: () => undefined } as Asset,
      {}
    );
    expect(await db.putAsset(proxied)).toEqual({ ok: true, value: undefined });
    await db.putDocument(document());

    const [stored] = value(await db.load())?.assets ?? [];
    expect(Object.keys(stored ?? {}).sort()).toEqual([
      "blob",
      "height",
      "id",
      "name",
      "source",
      "width"
    ]);
  });

  it("replaces an asset written twice", async () => {
    const db = createAutosaveDb({ factory: new IDBFactory() });
    await db.putAsset(asset("a1", "first"));
    await db.putAsset(asset("a1", "second"));
    await db.putDocument(document());

    const assets = value(await db.load())?.assets ?? [];
    expect(assets).toHaveLength(1);
    expect(await assets[0]?.blob.text()).toBe("second");
  });

  it("deletes the assets named, and only those", async () => {
    const db = createAutosaveDb({ factory: new IDBFactory() });
    for (const id of ["a1", "a2", "a3"]) await db.putAsset(asset(id));
    await db.putDocument(document());

    expect(await db.deleteAssets(["a1", "a3", "never-there"])).toEqual({
      ok: true,
      value: undefined
    });
    expect(await db.deleteAssets([])).toEqual({ ok: true, value: undefined });

    expect(value(await db.load())?.assets.map(a => a.id)).toEqual(["a2"]);
  });

  it("deletes the ids it was given, whatever happens to the list after", async () => {
    const db = createAutosaveDb({ factory: new IDBFactory() });
    await db.putAsset(asset("a1"));
    await db.putAsset(asset("a2"));
    await db.putDocument(document());

    const ids = ["a1"];
    const deleting = db.deleteAssets(ids);
    ids[0] = "a2";
    await deleting;

    expect(value(await db.load())?.assets.map(a => a.id)).toEqual(["a2"]);
  });
});

describe("document record", () => {
  it("stores the record and gives it back", async () => {
    const db = createAutosaveDb({ factory: new IDBFactory() });
    const record = document({
      pages: [page("p1", "a1"), { ...page("p2"), orientation: "landscape" }],
      currentPageIndex: 1,
      tray: ["a1"],
      hidden: ["a0"],
      file: {
        name: "Holidays.a4p",
        ref: { kind: "android", uri: "content://docs/1" }
      },
      dirty: true,
      savedAt: 1234
    });

    expect(await db.putDocument(record)).toEqual({
      ok: true,
      value: undefined
    });

    const loaded = value(await db.load());
    expect(loaded?.document).toEqual(record);
    expect(loaded?.document).not.toBe(record);
    expect(loaded?.assets).toEqual([]);
  });

  it("keeps one record: the last written", async () => {
    const factory = new IDBFactory();
    const db = createAutosaveDb({ factory });
    await db.putDocument(document({ savedAt: 1 }));
    await db.putDocument(document({ savedAt: 2 }));

    expect(value(await db.load())?.document.savedAt).toBe(2);
    const raw = await rawOpen(factory);
    const keys = await new Promise<IDBValidKey[]>(resolve => {
      const request = raw
        .transaction("document")
        .objectStore("document")
        .getAllKeys();
      request.onsuccess = () => resolve(request.result);
    });
    expect(keys).toEqual(["current"]);
    raw.close();
  });

  it("has nothing to load while only assets were written", async () => {
    const db = createAutosaveDb({ factory: new IDBFactory() });
    await db.putAsset(asset("a1"));
    expect(await db.load()).toEqual({ ok: true, value: null });
  });

  it.each([
    ["another version", { ...document(), version: 2 }],
    ["no version", { pages: [] }],
    ["not an object", "document"],
    ["null", null]
  ])("ignores a record of %s", async (_label, stored) => {
    const factory = new IDBFactory();
    const db = createAutosaveDb({ factory });
    await db.putAsset(asset("a1"));
    await db.putDocument(stored as unknown as AutosaveDocument);

    expect(await db.load()).toEqual({ ok: true, value: null });
  });
});

describe("replaceAll and clear", () => {
  it("replaces everything at once", async () => {
    const db = createAutosaveDb({ factory: new IDBFactory() });
    await db.putAsset(asset("old1"));
    await db.putAsset(asset("old2"));
    await db.putDocument(document({ tray: ["old1", "old2"] }));

    const next = document({ tray: ["new1"], savedAt: 9 });
    expect(await db.replaceAll(next, [asset("new1", "new bytes")])).toEqual({
      ok: true,
      value: undefined
    });

    const loaded = value(await db.load());
    expect(loaded?.document).toEqual(next);
    expect(loaded?.assets.map(a => a.id)).toEqual(["new1"]);
    expect(await loaded?.assets[0]?.blob.text()).toBe("new bytes");
  });

  it("does it in one transaction over both stores", async () => {
    const seen: string[][] = [];
    const factory = watched(new IDBFactory(), (_transaction, stores) => {
      seen.push([...stores].sort());
    });
    const db = createAutosaveDb({ factory });

    await db.replaceAll(document(), [asset("a1"), asset("a2")]);

    expect(seen).toEqual([["assets", "document"]]);
  });

  it("leaves what was there when the replacement fails", async () => {
    const db = createAutosaveDb({ factory: new IDBFactory() });
    await db.putAsset(asset("old1"));
    await db.putDocument(document({ tray: ["old1"] }));

    const broken = document({
      file: { name: "x", ref: () => undefined }
    });
    expect(await db.replaceAll(broken, [asset("new1")])).toEqual({
      ok: false,
      reason: "failed"
    });

    const loaded = value(await db.load());
    expect(loaded?.document.tray).toEqual(["old1"]);
    expect(loaded?.assets.map(a => a.id)).toEqual(["old1"]);
  });

  it("writes a document with no asset", async () => {
    const db = createAutosaveDb({ factory: new IDBFactory() });
    await db.putAsset(asset("old1"));
    await db.replaceAll(document(), []);
    expect(value(await db.load())?.assets).toEqual([]);
  });

  it("clears both stores", async () => {
    const db = createAutosaveDb({ factory: new IDBFactory() });
    await db.putAsset(asset("a1"));
    await db.putDocument(document());

    expect(await db.clear()).toEqual({ ok: true, value: undefined });
    expect(await db.load()).toEqual({ ok: true, value: null });

    // The asset is gone too, not only hidden behind the missing record.
    await db.putDocument(document());
    expect(value(await db.load())?.assets).toEqual([]);
  });
});

describe("failures", () => {
  it("reports a transaction aborted for lack of space as quota", async () => {
    let full = false;
    const factory = watched(new IDBFactory(), transaction => {
      if (full) {
        abortWith(transaction, new DOMException("full", "QuotaExceededError"));
      }
    });
    const db = createAutosaveDb({ factory });
    await db.putDocument(document({ savedAt: 1 }));

    full = true;
    expect(await db.putAsset(asset("a1"))).toEqual({
      ok: false,
      reason: "quota"
    });
    expect(await db.putDocument(document({ savedAt: 2 }))).toEqual({
      ok: false,
      reason: "quota"
    });
    expect(
      await db.replaceAll(document({ savedAt: 3 }), [asset("a2")])
    ).toEqual({ ok: false, reason: "quota" });

    // Nothing of the aborted writes is there, and the store still works.
    full = false;
    const loaded = value(await db.load());
    expect(loaded?.document.savedAt).toBe(1);
    expect(loaded?.assets).toEqual([]);
    expect(await db.putAsset(asset("a1"))).toEqual({
      ok: true,
      value: undefined
    });
  });

  it("reports any other abort as failed", async () => {
    let broken = true;
    const factory = watched(new IDBFactory(), transaction => {
      if (broken) abortWith(transaction, new DOMException("?", "UnknownError"));
    });
    const db = createAutosaveDb({ factory });

    expect(await db.putDocument(document())).toEqual({
      ok: false,
      reason: "failed"
    });
    expect(await db.load()).toEqual({ ok: false, reason: "failed" });
    broken = false;
    expect(await db.load()).toEqual({ ok: true, value: null });
  });

  it("reports an abort without an error as failed", async () => {
    const factory = watched(new IDBFactory(), transaction => {
      queueMicrotask(() => transaction.abort());
    });
    const db = createAutosaveDb({ factory });
    expect(await db.clear()).toEqual({ ok: false, reason: "failed" });
  });

  it("does not throw on a value that cannot be cloned", async () => {
    const db = createAutosaveDb({ factory: new IDBFactory() });
    const broken = document({ file: { name: "x", ref: () => undefined } });

    expect(await db.putDocument(broken)).toEqual({
      ok: false,
      reason: "failed"
    });
    expect(
      await db.putAsset({ ...asset("a1"), blob: (() => 0) as unknown as Blob })
    ).toEqual({ ok: false, reason: "failed" });

    expect(await db.putDocument(document())).toEqual({
      ok: true,
      value: undefined
    });
    expect(value(await db.load())?.assets).toEqual([]);
  });

  it("opens again after the connection was closed under it", async () => {
    let current: IDBDatabase | undefined;
    const real = new IDBFactory();
    const factory = {
      open: (name: string, version?: number) => {
        const request = real.open(name, version);
        request.addEventListener("success", () => {
          current = request.result;
        });
        return request;
      }
    } as unknown as IDBFactory;
    const db = createAutosaveDb({ factory });
    await db.putDocument(document());

    current?.close();
    expect(await db.load()).toEqual({ ok: false, reason: "failed" });
    expect(value(await db.load())?.document.savedAt).toBe(1);
  });
});

describe("calls made at the same time", () => {
  it("writes in the order of the calls", async () => {
    const db = createAutosaveDb({ factory: new IDBFactory() });

    // None is awaited: the first is still opening the database when the
    // others are made.
    const results = await Promise.all([
      db.putDocument(document({ savedAt: 1 })),
      db.putAsset(asset("a1")),
      db.putDocument(document({ savedAt: 2, tray: ["a1"] })),
      db.deleteAssets(["a1"]),
      db.putAsset(asset("a2")),
      db.putDocument(document({ savedAt: 3, tray: ["a2"] })),
      db.load()
    ]);

    expect(results.every(result => result.ok)).toBe(true);
    const loaded = value(results[6] as Awaited<ReturnType<typeof db.load>>);
    expect(loaded?.document.savedAt).toBe(3);
    expect(loaded?.assets.map(a => a.id)).toEqual(["a2"]);
  });

  it("starts a write only when the one before has ended", async () => {
    const events: string[] = [];
    let count = 0;
    const factory = watched(new IDBFactory(), transaction => {
      const index = (count += 1);
      events.push(`begin ${index}`);
      transaction.addEventListener("complete", () =>
        events.push(`end ${index}`)
      );
    });
    const db = createAutosaveDb({ factory });

    await Promise.all([
      db.putDocument(document({ savedAt: 1 })),
      db.putDocument(document({ savedAt: 2 })),
      db.putDocument(document({ savedAt: 3 }))
    ]);

    expect(events).toEqual([
      "begin 1",
      "end 1",
      "begin 2",
      "end 2",
      "begin 3",
      "end 3"
    ]);
    expect(value(await db.load())?.document.savedAt).toBe(3);
  });

  it("keeps the later record when the earlier write is slow to open", async () => {
    // The first call opens the database, and that open is held back; the
    // second call is made meanwhile and must still land last.
    const real = new IDBFactory();
    let release: () => void = () => undefined;
    const held = new Promise<void>(resolve => {
      release = resolve;
    });
    let opens = 0;
    const factory = {
      open: (name: string, version?: number) => {
        opens += 1;
        const request = real.open(name, version);
        const proxy = {} as {
          result: IDBDatabase;
          onsuccess?: () => void;
          onupgradeneeded?: (event: IDBVersionChangeEvent) => void;
        };
        request.onupgradeneeded = event => {
          proxy.result = request.result;
          proxy.onupgradeneeded?.(event);
        };
        request.onsuccess = () => {
          proxy.result = request.result;
          void held.then(() => proxy.onsuccess?.());
        };
        return proxy;
      }
    } as unknown as IDBFactory;
    const db = createAutosaveDb({ factory });

    const first = db.putDocument(document({ savedAt: 1 }));
    const second = db.putDocument(document({ savedAt: 2 }));
    await new Promise(resolve => setTimeout(resolve, 20));
    release();

    expect((await first).ok).toBe(true);
    expect((await second).ok).toBe(true);
    expect(opens).toBe(1);
    expect(value(await db.load())?.document.savedAt).toBe(2);
  });

  it("goes on with the calls behind one that failed", async () => {
    const db = createAutosaveDb({ factory: new IDBFactory() });
    const broken = document({ file: { name: "x", ref: () => undefined } });

    const [first, second, third] = await Promise.all([
      db.putDocument(document({ savedAt: 1 })),
      db.putDocument(broken),
      db.putDocument(document({ savedAt: 3 }))
    ]);

    expect(first.ok).toBe(true);
    expect(second).toEqual({ ok: false, reason: "failed" });
    expect(third.ok).toBe(true);
    expect(value(await db.load())?.document.savedAt).toBe(3);
  });
});

describe("requestPersistence", () => {
  it("is false where the storage manager is not there", async () => {
    vi.stubGlobal("navigator", {});
    const db = createAutosaveDb({ factory: new IDBFactory() });
    expect(await db.requestPersistence()).toBe(false);
  });

  it("asks once per instance and remembers the answer", async () => {
    const persist = vi.fn(() => Promise.resolve(true));
    vi.stubGlobal("navigator", { storage: { persist } });
    const db = createAutosaveDb({ factory: new IDBFactory() });

    expect(await db.requestPersistence()).toBe(true);
    expect(await db.requestPersistence()).toBe(true);
    expect(persist).toHaveBeenCalledTimes(1);

    await createAutosaveDb({ factory: new IDBFactory() }).requestPersistence();
    expect(persist).toHaveBeenCalledTimes(2);
  });

  it("is false when the browser says no", async () => {
    vi.stubGlobal("navigator", {
      storage: { persist: () => Promise.resolve(false) }
    });
    const db = createAutosaveDb({ factory: new IDBFactory() });
    expect(await db.requestPersistence()).toBe(false);
  });

  it("is false when asking fails", async () => {
    vi.stubGlobal("navigator", {
      storage: { persist: () => Promise.reject(new Error("no")) }
    });
    const db = createAutosaveDb({ factory: new IDBFactory() });
    expect(await db.requestPersistence()).toBe(false);
  });

  it("does not open the database", async () => {
    vi.stubGlobal("navigator", {});
    const open = vi.fn();
    const db = createAutosaveDb({ factory: { open } as unknown as IDBFactory });
    await db.requestPersistence();
    expect(open).not.toHaveBeenCalled();
  });
});
