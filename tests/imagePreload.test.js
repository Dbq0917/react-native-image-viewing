/**
 * Zero-dependency behavioral tests for the windowed image preload queue and
 * one real React Test Renderer case for the iOS ImageItem component.
 *
 * Run via `yarn test` (compiles the tested source to CommonJS first).
 */

const assert = require("assert");
const Module = require("module");
const React = require("react");

const originalModuleLoad = Module._load;
const nativePrefetchCalls = [];

const createHostComponent = (name) =>
  React.forwardRef((props, ref) =>
    React.createElement(name, Object.assign({}, props, { ref }))
  );

const View = createHostComponent("View");
const Text = createHostComponent("Text");
const ScrollView = createHostComponent("ScrollView");
const ActivityIndicator = createHostComponent("ActivityIndicator");
const ImageHost = createHostComponent("Image");

const TouchableWithoutFeedback = React.forwardRef((props, ref) =>
  React.createElement(
    "TouchableWithoutFeedback",
    Object.assign({}, props, { ref }),
    props.children
  )
);

const MockImage = Object.assign(ImageHost, {
  getSizeWithHeaders: (_uri, _headers, onSuccess) => {
    setTimeout(() => onSuccess(120, 240), 0);
  },
  resolveAssetSource: () => ({ width: 120, height: 240 }),
  prefetch: async (uri) => {
    nativePrefetchCalls.push(uri);
    return true;
  },
});

class MockAnimatedValue {
  constructor(value = 0) {
    this._value = value;
  }

  interpolate() {
    return this;
  }

  setValue(value) {
    this._value = value;
  }

  getValue() {
    return this._value;
  }
}

class MockAnimatedValueXY {
  constructor(value = { x: 0, y: 0 }) {
    this.x = new MockAnimatedValue(value.x || 0);
    this.y = new MockAnimatedValue(value.y || 0);
  }

  getTranslateTransform() {
    return [
      { translateX: this.x._value },
      { translateY: this.y._value },
    ];
  }
}

const MockAnimatedImage = React.forwardRef((props, ref) =>
  React.createElement(MockImage, Object.assign({}, props, { ref }))
);

const reactNativeMock = {
  View,
  Text,
  ScrollView,
  ActivityIndicator,
  TouchableWithoutFeedback,
  Image: MockImage,
  Animated: {
    Value: MockAnimatedValue,
    ValueXY: MockAnimatedValueXY,
    Image: MockAnimatedImage,
  },
  Dimensions: {
    get: () => ({ width: 375, height: 667, scale: 2, fontScale: 1 }),
  },
  StyleSheet: {
    create: (styles) => styles,
  },
  Platform: {
    OS: "ios",
    select: (selection) => selection.ios || selection.default,
  },
  AppState: {
    addEventListener: () => ({ remove: () => undefined }),
    removeEventListener: () => undefined,
  },
};

Module._load = function mockReactNative(request, parent, isMain) {
  if (request === "react-native") {
    return reactNativeMock;
  }
  return originalModuleLoad.call(this, request, parent, isMain);
};

const { ImagePreloadQueue } = require("../.test-build/preload/PreloadQueue.js");
const storageModule = require("../.test-build/preload/storage.js");
const registryModule = require("../.test-build/preload/registry.js");
const ImageItemModule = require("../.test-build/components/ImageItem/ImageItem.ios.js");
const TestRenderer = require("react-test-renderer");

const {
  MemoryPreloadStorage,
  PRELOAD_STATE_STORAGE_KEY,
  decodeSnapshot,
  parseLegacyFetchedValue,
  readLegacyFetchedData,
} = storageModule;
const ImageItem = ImageItemModule.default;
const { act } = TestRenderer;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const image = (index) => ({
  uri: `https://cdn.example.com/album/${index}.jpg`,
});
const images = Array.from({ length: 40 }, (_, index) => image(index));
const suffix = (key) => key.split("/").pop();

let passed = 0;
let failed = 0;
let testChain = Promise.resolve();

const test = (name, fn) => {
  testChain = testChain.then(async () => {
    try {
      await fn();
      passed += 1;
      console.log(`  ok - ${name}`);
    } catch (error) {
      failed += 1;
      process.exitCode = 1;
      console.error(`  FAIL - ${name}`);
      console.error(error && error.stack ? error.stack : error);
    }
  });
};

const runTests = async () => {
  console.log("legacy persistence compatibility");

  test("parses the old comma-separated position string", () => {
    const positions = parseLegacyFetchedValue("0, 1,3,7");
    assert.deepStrictEqual(positions.indices, [0, 1, 3, 7]);
    assert.deepStrictEqual(positions.keys, []);

    const mixed = parseLegacyFetchedValue('["2", "https://x/a.jpg", 4]');
    assert.deepStrictEqual(mixed.indices, [2, 4]);
    assert.deepStrictEqual(mixed.keys, ["https://x/a.jpg"]);

    const objectRecord = parseLegacyFetchedValue({
      fetched: "1,2",
      imageKeys: ["https://x/b.jpg"],
    });
    assert.deepStrictEqual(objectRecord.indices, [1, 2]);
    assert.deepStrictEqual(objectRecord.keys, ["https://x/b.jpg"]);

    const plainKeys = parseLegacyFetchedValue("https://x/a.jpg,https://x/b.jpg");
    assert.deepStrictEqual(plainKeys.indices, []);
    assert.deepStrictEqual(plainKeys.keys, [
      "https://x/a.jpg",
      "https://x/b.jpg",
    ]);
  });

  test("discovers a legacy position string under an arbitrary storage key", async () => {
    const storage = new MemoryPreloadStorage();
    storage.setRaw("my-app/gallery/fetched-positions", "4,6");

    const result = await readLegacyFetchedData(storage);
    assert.deepStrictEqual(result.data.indices, [4, 6]);
    assert.ok(
      result.readKeys.includes("my-app/gallery/fetched-positions"),
      "scanned legacy key should be read"
    );
  });

  console.log("windowed scheduling and shared deduplication");

  test("only fetches current page plus a small radius and caps concurrency", async () => {
    const calls = [];
    const activeKeys = new Set();
    const gates = new Map();
    let maxActive = 0;

    const executor = (target) => {
      calls.push(target.key);
      activeKeys.add(target.key);
      maxActive = Math.max(maxActive, activeKeys.size);
      return new Promise((resolve) => {
        gates.set(target.key, () => {
          activeKeys.delete(target.key);
          resolve(true);
        });
      });
    };

    const queue = new ImagePreloadQueue({
      maxConcurrency: 3,
      radius: 2,
      storage: new MemoryPreloadStorage(),
      persistDebounceMs: 10000,
      executor,
    });

    await queue.updateWindow({ images, currentIndex: 2 });
    await delay(5);

    assert.deepStrictEqual(calls.map(suffix), ["2.jpg", "1.jpg", "3.jpg"]);
    assert.strictEqual(maxActive, 3);
    assert.strictEqual(queue.activeRequestCount, 3);

    Array.from(gates.values()).forEach((release) => release());
    await delay(20);
    Array.from(gates.values()).forEach((release) => release());
    await delay(20);

    assert.deepStrictEqual(calls.map(suffix).sort(), [
      "0.jpg",
      "1.jpg",
      "2.jpg",
      "3.jpg",
      "4.jpg",
    ]);
    assert.strictEqual(calls.length, 5);
    queue.dispose();
  });

  test("dedupes concurrent and completed requests for the same key", async () => {
    let calls = 0;
    const queue = new ImagePreloadQueue({
      maxConcurrency: 3,
      executor: async () => {
        calls += 1;
        return true;
      },
    });

    const first = queue.prefetchImage(image(9), 9);
    const second = queue.prefetchImage(image(9), 9);
    const results = await Promise.all([first, second]);
    assert.deepStrictEqual(results, [true, true]);
    assert.strictEqual(calls, 1);

    const cached = await queue.prefetchImage(image(9), 9);
    assert.strictEqual(cached, true);
    assert.strictEqual(calls, 1);
    queue.dispose();
  });

  test("a rendered image load marks the key fetched for later windows", async () => {
    let calls = 0;
    const storage = new MemoryPreloadStorage();
    const queue = new ImagePreloadQueue({
      storage,
      radius: 0,
      persistDebounceMs: 10000,
      executor: async () => {
        calls += 1;
        return true;
      },
    });

    queue.markImageLoaded(images[5], 5);
    assert.strictEqual(queue.getStatus(images[5].uri), "succeeded");

    await queue.updateWindow({ images, currentIndex: 5, radius: 0 });
    await delay(10);
    assert.strictEqual(calls, 0);

    await queue.flush();
    const snapshot = decodeSnapshot(storage.getRaw(PRELOAD_STATE_STORAGE_KEY));
    assert.ok(snapshot && snapshot.entries[images[5].uri]);
    queue.dispose();
  });

  test("two viewer windows share one runtime queue", async () => {
    registryModule.resetSharedPreloadQueue();
    let calls = 0;
    const sharedStorage = new MemoryPreloadStorage();
    const executor = async () => {
      calls += 1;
      return true;
    };

    const windowA = registryModule.getSharedPreloadQueue({
      storage: sharedStorage,
      executor,
      maxConcurrency: 3,
      radius: 2,
      persistDebounceMs: 10000,
    });
    const windowB = registryModule.getSharedPreloadQueue();
    assert.strictEqual(windowA, windowB);

    await windowA.updateWindow({ images, currentIndex: 0 });
    await windowB.updateWindow({ images, currentIndex: 0 });
    await delay(20);

    assert.strictEqual(calls, 3);
    await windowA.flush();
    registryModule.resetSharedPreloadQueue();
  });

  test("the default shared queue calls React Native Image.prefetch", async () => {
    registryModule.resetSharedPreloadQueue();
    nativePrefetchCalls.length = 0;

    const queue = registryModule.getSharedPreloadQueue();
    await queue.updateWindow({
      images: [{ uri: "https://native.example.com/current.jpg" }],
      currentIndex: 0,
      radius: 0,
    });
    await delay(10);

    assert.deepStrictEqual(nativePrefetchCalls, [
      "https://native.example.com/current.jpg",
    ]);
    registryModule.resetSharedPreloadQueue();
  });

  console.log("persistence, migration and fault tolerance");

  test("migrates legacy positions and skips them after a cold reload", async () => {
    const storage = new MemoryPreloadStorage();
    storage.setRaw("@react-native-image-viewing/prefetched", "1,3,7");

    const firstCalls = [];
    const firstQueue = new ImagePreloadQueue({
      storage,
      radius: 2,
      persistDebounceMs: 5,
      executor: async (target) => {
        firstCalls.push(target.key);
        return true;
      },
    });

    await firstQueue.updateWindow({ images, currentIndex: 2 });
    await delay(30);
    await firstQueue.flush();

    const snapshot = decodeSnapshot(storage.getRaw(PRELOAD_STATE_STORAGE_KEY));
    assert.ok(snapshot, "new snapshot should be written");
    [1, 3, 7].forEach((index) => {
      assert.strictEqual(snapshot.entries[images[index].uri].status, "succeeded");
    });
    assert.ok(!firstCalls.includes(images[1].uri));
    assert.ok(!firstCalls.includes(images[3].uri));
    assert.ok(firstCalls.includes(images[2].uri));
    firstQueue.dispose();

    const coldCalls = [];
    const coldQueue = new ImagePreloadQueue({
      storage,
      radius: 2,
      persistDebounceMs: 5,
      executor: async (target) => {
        coldCalls.push(target.key);
        return true;
      },
    });

    await coldQueue.updateWindow({ images, currentIndex: 2 });
    await delay(30);
    await coldQueue.flush();
    assert.deepStrictEqual(coldCalls, []);
    coldQueue.dispose();
  });

  test("corrupt or externally changed storage never blocks scheduling", async () => {
    const storage = new MemoryPreloadStorage();
    storage.setRaw(PRELOAD_STATE_STORAGE_KEY, "{corrupt-json");
    storage.setRaw("@react-native-image-viewing/prefetched", "0,2");
    const calls = [];
    const queue = new ImagePreloadQueue({
      storage,
      radius: 2,
      persistDebounceMs: 10000,
      executor: async (target) => {
        calls.push(target.key);
        return true;
      },
    });

    await queue.updateWindow({ images, currentIndex: 2 });
    await delay(15);

    assert.deepStrictEqual(calls.sort(), [
      images[1].uri,
      images[3].uri,
      images[4].uri,
    ].sort());
    queue.dispose();
  });

  test("storage write failures such as ENOSPC do not block paging", async () => {
    const failingStorage = {
      getItem: async () => null,
      setItem: async () => {
        throw new Error("ENOSPC: no space left on device");
      },
      removeItem: async () => undefined,
    };
    const calls = [];
    const queue = new ImagePreloadQueue({
      storage: failingStorage,
      radius: 1,
      persistDebounceMs: 1,
      executor: async (target) => {
        calls.push(target.key);
        return true;
      },
    });

    await queue.updateWindow({ images, currentIndex: 1 });
    await delay(25);
    await assert.doesNotReject(() => queue.flush());
    assert.deepStrictEqual(
      calls.sort(),
      [images[0].uri, images[1].uri, images[2].uri].sort()
    );
    queue.dispose();
  });

  test("failed requests use exponential backoff and are not retried on every update", async () => {
    let attempts = 0;
    const queue = new ImagePreloadQueue({
      maxConcurrency: 1,
      radius: 0,
      retryBaseMs: 50,
      retryMaxMs: 200,
      maxRetries: 5,
      storage: new MemoryPreloadStorage(),
      persistDebounceMs: 10000,
      executor: async () => {
        attempts += 1;
        if (attempts < 3) {
          throw new Error("network unavailable");
        }
        return true;
      },
    });

    const singleImage = [image(0)];
    await queue.updateWindow({ images: singleImage, currentIndex: 0 });
    await delay(10);
    assert.strictEqual(attempts, 1);
    assert.strictEqual(queue.getStatus(image(0).uri), "failed");

    await queue.updateWindow({ images: singleImage, currentIndex: 0 });
    await delay(10);
    assert.strictEqual(attempts, 1);

    await delay(250);
    assert.strictEqual(attempts, 3);
    assert.strictEqual(queue.getStatus(image(0).uri), "succeeded");
    queue.dispose();
  });

  console.log("rendering component");

  test("ImageItem renders the source, shows loading, and retries after onError", async () => {
    const source = { uri: "https://cdn.example.com/render/third.jpg" };
    let renderer;
    let imageLoadEvents = 0;

    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(ImageItem, {
          imageSrc: source,
          onRequestClose: () => undefined,
          onZoom: () => undefined,
          onLongPress: () => undefined,
          delayLongPress: 800,
          onImageLoaded: () => {
            imageLoadEvents += 1;
          },
        })
      );
    });

    await act(async () => {
      await delay(10);
    });

    const imageNodes = renderer.root.findAll((node) => node.type === "Image");
    assert.strictEqual(imageNodes.length, 1);
    assert.strictEqual(imageNodes[0].props.source.uri, source.uri);
    assert.strictEqual(
      renderer.root.findAll((node) => node.type === "ActivityIndicator").length,
      1
    );

    await act(async () => {
      imageNodes[0].props.onLoad();
    });
    assert.strictEqual(imageLoadEvents, 1);
    assert.strictEqual(
      renderer.root.findAll((node) => node.type === "ActivityIndicator").length,
      0
    );

    const loadedImage = renderer.root.findAll((node) => node.type === "Image")[0];
    await act(async () => {
      loadedImage.props.onError();
    });

    const retryLabel = renderer.root.findAll(
      (node) => node.type === "Text" && node.props.children === "Retry"
    );
    assert.strictEqual(retryLabel.length, 1);

    const retryControl = renderer.root
      .findAll((node) => node.type === "TouchableWithoutFeedback")
      .find((node) => node.props.accessibilityLabel === "Retry image");
    assert.ok(retryControl, "retry control should be rendered");

    await act(async () => {
      retryControl.props.onPress();
    });

    assert.strictEqual(
      renderer.root.findAll((node) => node.type === "ActivityIndicator").length,
      1
    );
    assert.strictEqual(
      renderer.root.findAll((node) => node.type === "Text" && node.props.children === "Retry").length,
      0
    );

    const retriedImage = renderer.root.findAll((node) => node.type === "Image")[0];
    await act(async () => {
      retriedImage.props.onLoad();
    });
    assert.strictEqual(imageLoadEvents, 2);
    assert.strictEqual(
      renderer.root.findAll((node) => node.type === "ActivityIndicator").length,
      0
    );

    await act(async () => {
      renderer.unmount();
    });
  });

  await testChain;
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exit(1);
  }
};

runTests().catch((error) => {
  console.error(error);
  process.exit(1);
});
