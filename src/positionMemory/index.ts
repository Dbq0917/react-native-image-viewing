/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

export { PositionStore } from "./PositionStore";
export {
  MemoryStorage,
  FallbackStorage,
  encodeRecord,
  decodeRecord,
  positionStorageKey,
  POSITION_STORAGE_PREFIX,
} from "./storage";
export { createDefaultStorage } from "./defaultStorage";
export {
  clampIndex,
  resolvePosition,
  isSamePositionTarget,
  getIndexFromScrollX,
} from "./resolvePosition";
export { getImageKey, defaultKeyExtractor } from "./keys";
export {
  useAlbumPosition,
  default as useAlbumPositionDefault,
} from "./useAlbumPosition";
export {
  getDefaultPositionStore,
  getStoreForStorage,
  rememberAlbumPosition,
} from "./storeRegistry";
export {
  PositionRecord,
  PositionUpdate,
  PositionStorage,
  PositionChangeListener,
  PositionChangeMeta,
  PositionChangeReason,
  PositionResolveMatch,
  ResolvedPosition,
  KeyExtractor,
  PositionStoreOptions,
} from "./types";
export { AlbumPositionController } from "./useAlbumPosition";
