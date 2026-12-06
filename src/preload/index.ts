/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

export { ImagePreloadQueue } from "./PreloadQueue";
export { useWindowedImagePreload } from "./useWindowedImagePreload";
export {
  getSharedPreloadQueue,
  getPreloadQueue,
  resetSharedPreloadQueue,
} from "./registry";
export { nativePreloadExecutor } from "./executor";
export { createDefaultPreloadStorage } from "./defaultStorage";
export {
  MemoryPreloadStorage,
  PRELOAD_STATE_STORAGE_KEY,
  LEGACY_STORAGE_KEYS,
  legacyAlbumStorageKeys,
  createEmptySnapshot,
  encodeSnapshot,
  decodeSnapshot,
  parseLegacyFetchedValue,
  readLegacyFetchedData,
} from "./storage";
export {
  defaultKeyExtractor,
  getImageKey,
  normalizeRadius,
  normalizeConcurrency,
  deriveAlbumId,
  DEFAULT_PRELOAD_RADIUS,
  DEFAULT_PRELOAD_CONCURRENCY,
  DEFAULT_RETRY_BASE_MS,
  DEFAULT_RETRY_MAX_MS,
  DEFAULT_MAX_RETRIES,
} from "./keys";
export {
  KeyExtractor,
  PreloadStorage,
  PreloadStatus,
  PreloadEntryStatus,
  PreloadEntryRecord,
  PreloadSnapshot,
  PreloadTarget,
  PreloadExecutor,
  PreloadWindowInput,
  PreloadQueueOptions,
  LegacyFetchedData,
  LegacyImportResult,
} from "./types";
