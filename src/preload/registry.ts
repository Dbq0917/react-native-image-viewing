/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import { ImagePreloadQueue } from "./PreloadQueue";
import { createDefaultPreloadStorage } from "./defaultStorage";
import { nativePreloadExecutor } from "./executor";
import { PreloadQueueOptions, PreloadStorage } from "./types";

const SHARED_QUEUE_GLOBAL_KEY =
  "__REACT_NATIVE_IMAGE_VIEWING_SHARED_PRELOAD_QUEUE__";

type QueueGlobal = typeof globalThis & {
  [SHARED_QUEUE_GLOBAL_KEY]?: ImagePreloadQueue;
};

const queuesByStorage = new Map<PreloadStorage, ImagePreloadQueue>();

const createQueue = (
  options: PreloadQueueOptions = {}
): ImagePreloadQueue =>
  new ImagePreloadQueue({
    ...options,
    storage: options.storage ?? createDefaultPreloadStorage(),
    executor: options.executor ?? nativePreloadExecutor,
  });

/**
 * The one queue shared by every viewer window in this JavaScript runtime.
 * Storing it on `globalThis` also keeps deduplication working if the library
 * is loaded through more than one module instance.
 */
export const getSharedPreloadQueue = (
  options?: PreloadQueueOptions
): ImagePreloadQueue => {
  const global = globalThis as QueueGlobal;
  const existing = global[SHARED_QUEUE_GLOBAL_KEY];
  if (existing) {
    return existing;
  }

  const queue = createQueue(options);
  global[SHARED_QUEUE_GLOBAL_KEY] = queue;
  return queue;
};

/**
 * Return a shared queue for an injected storage backend. Viewers using the
 * same custom storage still share one scheduler and one in-flight dedupe map.
 */
export const getPreloadQueue = (
  options: PreloadQueueOptions = {}
): ImagePreloadQueue => {
  if (!options.storage) {
    return getSharedPreloadQueue(options);
  }

  const existing = queuesByStorage.get(options.storage);
  if (existing) {
    return existing;
  }

  const queue = createQueue(options);
  queuesByStorage.set(options.storage, queue);
  return queue;
};

/** Test/debug helper: dispose and remove the runtime-wide singleton. */
export const resetSharedPreloadQueue = (): void => {
  const global = globalThis as QueueGlobal;
  const queue = global[SHARED_QUEUE_GLOBAL_KEY];
  if (queue) {
    queue.dispose();
    delete global[SHARED_QUEUE_GLOBAL_KEY];
  }
  queuesByStorage.clear();
};
