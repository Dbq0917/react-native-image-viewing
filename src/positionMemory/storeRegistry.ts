/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import { PositionStore } from "./PositionStore";
import { createDefaultStorage } from "./defaultStorage";
import { PositionStorage, PositionUpdate } from "./types";

const defaultStore = new PositionStore(createDefaultStorage());
const storesByStorage = new Map<PositionStorage, PositionStore>();

/** The runtime-wide shared store used by every `ImageViewing` instance. */
export const getDefaultPositionStore = (): PositionStore => defaultStore;

/**
 * Return the shared store for an injected storage adapter. Instances that pass
 * the same adapter still share one coordinator (and therefore one position
 * stream across pages).
 */
export const getStoreForStorage = (
  storage?: PositionStorage
): PositionStore => {
  if (!storage) {
    return defaultStore;
  }
  const existing = storesByStorage.get(storage);
  if (existing) {
    return existing;
  }
  const store = new PositionStore(storage);
  storesByStorage.set(storage, store);
  return store;
};

/**
 * Imperatively record a position for an album. Hosts can call this before
 * opening the viewer from a specific thumbnail so the explicit selection is
 * what gets restored on the first frame.
 */
export const rememberAlbumPosition = (
  albumId: string,
  update: PositionUpdate,
  storage?: PositionStorage
): void => {
  getStoreForStorage(storage).update(albumId, update, { origin: "host" });
};
