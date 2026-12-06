/**
 * Zero-dependency behavioral tests for the album position memory core.
 * Run via `yarn test:memory` (compiles the core to CommonJS and runs this
 * file with node:assert).
 */

const assert = require("assert");

const {
  PositionStore,
} = require("../.test-build/positionMemory/PositionStore.js");
const storageMod = require("../.test-build/positionMemory/storage.js");
const resolveMod = require("../.test-build/positionMemory/resolvePosition.js");
const keysMod = require("../.test-build/positionMemory/keys.js");

const {
  MemoryStorage,
  FallbackStorage,
  decodeRecord,
  positionStorageKey,
} = storageMod;
const { resolvePosition, clampIndex, getIndexFromScrollX } = resolveMod;
const { getImageKey } = keysMod;

let passed = 0;
let testChain = Promise.resolve();
const test = (name, fn) => {
  testChain = testChain.then(async () => {
    try {
      await fn();
      passed += 1;
      console.log(`  ok - ${name}`);
    } catch (error) {
      console.error(`  FAIL - ${name}`);
      console.error(error && error.stack ? error.stack : error);
      process.exitCode = 1;
    }
  });
};
const waitForTests = () => testChain;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const images = (uris) => uris.map((uri) => ({ uri }));

async function main() {
  console.log("resolvePosition / clamping");

  test("falls back to the prop index when there is no record", () => {
    const result = resolvePosition(null, images(["a", "b", "c"]), undefined, 2);
    assert.strictEqual(result.index, 2);
    assert.strictEqual(result.match, "default");
  });

  test("clamps an oversized fallback index", () => {
    const result = resolvePosition(null, images(["a"]), undefined, 9);
    assert.strictEqual(result.index, 0);
    assert.strictEqual(result.match, "default");
  });

  test("uses a numeric index that is still in range", () => {
    const record = { version: 1, updatedAt: 1, index: 3 };
    const result = resolvePosition(record, images(["u0", "u1", "u2", "u3", "u4"]));
    assert.strictEqual(result.index, 3);
    assert.strictEqual(result.match, "index");
  });

  test("clamps an out-of-range record to the nearest edge (no blank page)", () => {
    const record = { version: 1, updatedAt: 1, index: 9, itemKey: "gone" };
    const result = resolvePosition(record, images(["a", "b", "c", "d", "e"]));
    assert.strictEqual(result.index, 4);
    assert.strictEqual(result.match, "clamped");
  });

  test("clamps a negative record to zero", () => {
    const record = { version: 1, updatedAt: 1, index: -4 };
    const result = resolvePosition(record, images(["a", "b"]));
    assert.strictEqual(result.index, 0);
    assert.strictEqual(result.match, "clamped");
  });

  test("relocates the same image by stable key after the index shrinks", () => {
    // Old gallery had 10 images; backend now returns 4 and the remembered
    // uri (old index 9) still exists at new index 1.
    const record = { version: 2, updatedAt: 2, index: 9, itemKey: "uri-keep" };
    const current = images(["uri-first", "uri-keep", "uri-third", "uri-fourth"]);
    const result = resolvePosition(record, current);
    assert.strictEqual(result.index, 1);
    assert.strictEqual(result.match, "key");
  });

  test("key match wins over a stale numeric index even when index is valid", () => {
    const record = { version: 2, updatedAt: 2, index: 0, itemKey: "uri-b" };
    const current = images(["uri-a", "uri-b", "uri-c"]);
    const result = resolvePosition(record, current);
    assert.strictEqual(result.index, 1);
    assert.strictEqual(result.match, "key");
  });

  test("returns 0 for an empty gallery without throwing", () => {
    const record = { version: 1, updatedAt: 1, index: 2 };
    const result = resolvePosition(record, []);
    assert.strictEqual(result.index, 0);
  });

  test("clampIndex is defensive about non-finite values", () => {
    assert.strictEqual(clampIndex(Number.NaN, 3), 0);
    assert.strictEqual(clampIndex(Infinity, 3), 2);
    assert.strictEqual(clampIndex(-Infinity, 3), 0);
  });

  test("derives page index from scroll offset", () => {
    assert.strictEqual(getIndexFromScrollX(0, 375), 0);
    assert.strictEqual(getIndexFromScrollX(750, 375), 2);
    assert.strictEqual(getIndexFromScrollX(-10, 375), 0);
    assert.strictEqual(getIndexFromScrollX(100, 0), null);
  });

  test("getImageKey mirrors the list key extractor default", () => {
    assert.strictEqual(getImageKey({ uri: "https://x/a.jpg" }, 0), "https://x/a.jpg");
    assert.strictEqual(getImageKey(12345, 2), "12345");
    assert.strictEqual(getImageKey({}, 7), "image-7");
    assert.strictEqual(
      getImageKey({ uri: "u" }, 1, (_item, index) => `custom-${index}`),
      "custom-1"
    );
  });

  console.log("PositionStore persistence and reload");

  test("persists the latest position and restores it in a fresh store", async () => {
    const storage = new MemoryStorage();
    const first = new PositionStore(storage, { debounceMs: 5 });
    first.update("album-a", { index: 4, itemKey: "uri-4" }, { origin: "page-1" });
    await first.flush("album-a");

    const raw = storage.getRaw(positionStorageKey("album-a"));
    const decoded = decodeRecord(raw);
    assert.ok(decoded, "record should be serialized");
    assert.strictEqual(decoded.index, 4);
    assert.strictEqual(decoded.itemKey, "uri-4");

    const second = new PositionStore(storage, { debounceMs: 5 });
    const restored = await second.load("album-a");
    assert.strictEqual(restored.index, 4);
    assert.strictEqual(second.peek("album-a").itemKey, "uri-4");
    first.dispose();
    second.dispose();
  });

  test("reopening reads synchronously from the shared in-memory record", () => {
    const store = new PositionStore(new MemoryStorage());
    store.update("album-b", { index: 6 }, { origin: "viewer-1" });
    assert.strictEqual(store.peek("album-b").index, 6);
    store.dispose();
  });

  console.log("Cross-page sync and version ordering");

  test("two subscribers (two pages) both receive every accepted move", () => {
    const store = new PositionStore(new MemoryStorage());
    const pageA = [];
    const pageB = [];
    const unsubA = store.subscribe("album-c", (record, meta) =>
      pageA.push({ index: record.index, origin: meta.origin })
    );
    const unsubB = store.subscribe("album-c", (record, meta) =>
      pageB.push({ index: record.index, origin: meta.origin })
    );

    store.update("album-c", { index: 1 }, { origin: "page-A" });
    store.update("album-c", { index: 2 }, { origin: "page-B" });
    store.update("album-c", { index: 3 }, { origin: "page-A" });

    assert.deepStrictEqual(pageA.map((e) => e.index), [1, 2, 3]);
    assert.deepStrictEqual(pageB.map((e) => e.index), [1, 2, 3]);
    assert.strictEqual(pageB[1].origin, "page-B");

    unsubA();
    store.update("album-c", { index: 4 }, { origin: "page-B" });
    assert.deepStrictEqual(pageA.map((e) => e.index), [1, 2, 3]);
    assert.deepStrictEqual(pageB.map((e) => e.index), [1, 2, 3, 4]);
    store.dispose();
  });

  test("idempotent echo updates do not bump version or broadcast", () => {
    const store = new PositionStore(new MemoryStorage());
    let notifications = 0;
    store.subscribe("album-d", () => {
      notifications += 1;
    });
    store.update("album-d", { index: 2, itemKey: "k2" }, { origin: "a" });
    const versionAfterFirst = store.peek("album-d").version;
    store.update("album-d", { index: 2, itemKey: "k2" }, { origin: "b" });
    store.update("album-d", { index: 2 }, { origin: "b" }); // missing key normalized
    assert.strictEqual(store.peek("album-d").version, versionAfterFirst);
    assert.strictEqual(notifications, 1);
    store.dispose();
  });

  test("rapid flips coalesce to the latest record on disk (no stale clobber)", async () => {
    const storage = new MemoryStorage();
    const store = new PositionStore(storage, { debounceMs: 30 });
    for (let i = 0; i < 20; i += 1) {
      store.update("album-e", { index: i }, { origin: "rapid" });
    }
    await delay(120);
    const decoded = decodeRecord(storage.getRaw(positionStorageKey("album-e")));
    assert.strictEqual(decoded.index, 19, "only the latest position may be written");
    assert.strictEqual(store.peek("album-e").index, 19);
    store.dispose();
  });

  test("a slow disk read never rolls back a newer in-session move", async () => {
    let resolveRead;
    const writtenValues = [];
    const hangingStorage = {
      getItem: () => new Promise((resolve) => {
        resolveRead = resolve;
      }),
      setItem: async (key, value) => {
        writtenValues.push(value);
      },
    };
    const store = new PositionStore(hangingStorage, {
      loadTimeoutMs: 50,
      debounceMs: 5,
    });
    const loadPromise = store.load("album-f");
    await delay(10);
    // User flips while the initial read is still pending.
    store.update("album-f", { index: 1 }, { origin: "viewer-1" });
    resolveRead(JSON.stringify({ version: 99, updatedAt: 1, index: 9 }));
    await loadPromise;
    await delay(20);
    assert.strictEqual(store.peek("album-f").index, 1, "live move wins over stale disk");
    await store.flush("album-f");
    const repaired = decodeRecord(writtenValues[writtenValues.length - 1]);
    assert.strictEqual(repaired.index, 1, "stale disk is repaired with the live position");
    store.dispose();
  });

  console.log("Storage failures and recovery");

  test("a rejected first write is retried and later flips are remembered", async () => {
    let failuresLeft = 2;
    const calls = [];
    const flakyStorage = {
      async getItem() {
        return null;
      },
      async setItem(key, value) {
        calls.push(value);
        if (failuresLeft > 0) {
          failuresLeft -= 1;
          throw new Error("EACCES: first write blocked");
        }
      },
    };
    const store = new PositionStore(flakyStorage, {
      debounceMs: 5,
      retryBaseMs: 10,
      retryMaxMs: 20,
    });

    store.update("album-g", { index: 2 }, { origin: "viewer-1" });
    await store.flush("album-g"); // first attempt fails, retry scheduled
    assert.strictEqual(store.peek("album-g").index, 2, "memory stays authoritative");

    await delay(80); // backoff retries exhaust the two injected failures
    assert.strictEqual(failuresLeft, 0);
    assert.ok(calls.length >= 3, `expected retries, got ${calls.length} writes`);
    const lastWritten = decodeRecord(calls[calls.length - 1]);
    assert.strictEqual(lastWritten.index, 2);

    // Subsequent navigation must still persist after the first blocked write.
    store.update("album-g", { index: 5 }, { origin: "viewer-1" });
    await delay(40);
    const newest = decodeRecord(calls[calls.length - 1]);
    assert.strictEqual(newest.index, 5);
    assert.strictEqual(store.peek("album-g").index, 5);
    store.dispose();
  });

  test("a permanently failing storage never breaks updates or subscriptions", async () => {
    const badStorage = {
      async getItem() {
        throw new Error("storage cleared");
      },
      async setItem() {
        throw new Error("write blocked forever");
      },
    };
    const store = new PositionStore(badStorage, {
      debounceMs: 5,
      retryBaseMs: 10,
      retryMaxMs: 15,
    });
    let seen = -1;
    store.subscribe("album-h", (record) => {
      seen = record.index;
    });
    await store.load("album-h"); // read failure -> null, no throw
    store.update("album-h", { index: 7 }, { origin: "viewer-1" });
    await store.flush("album-h").catch(() => undefined);
    assert.strictEqual(seen, 7);
    assert.strictEqual(store.peek("album-h").index, 7);
    store.dispose();
    await delay(30); // let any scheduled retry settle; dispose cleared timers
  });

  test("corrupt payloads are treated as misses and repaired by the next write", async () => {
    const storage = new MemoryStorage();
    storage.setItem(positionStorageKey("album-i"), "{not json");
    const store = new PositionStore(storage, { debounceMs: 5 });
    const record = await store.load("album-i");
    assert.strictEqual(record, null);
    store.update("album-i", { index: 3 }, { origin: "viewer-1" });
    await store.flush("album-i");
    const repaired = decodeRecord(storage.getRaw(positionStorageKey("album-i")));
    assert.strictEqual(repaired.index, 3);
    store.dispose();
  });

  test("FallbackStorage uses the next backend when the primary rejects", async () => {
    const primary = {
      async getItem() {
        return null;
      },
      async setItem() {
        throw new Error("blocked");
      },
    };
    const secondary = new MemoryStorage();
    const fallback = new FallbackStorage([primary, secondary]);
    await fallback.setItem("k", "v");
    assert.strictEqual(await fallback.getItem("k"), "v");
  });

  await waitForTests();
  console.log(`\n${passed} assertion groups completed.`);
  if (process.exitCode) {
    console.error("Some tests failed.");
    process.exit(process.exitCode);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
