/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import { ImageSource } from "../@types";

/**
 * A persisted "last viewed position" for one album.
 *
 * `index` is the zero-based position at the time the record was written and may
 * become out of range after the backend delivers a shorter gallery. `itemKey`
 * is the stable identity of the image (the same value used as the
 * VirtualizedList key) and is used to relocate the image when the list changes.
 */
export type PositionRecord = {
  /** Monotonic per-album version, used to reject stale writes. */
  version: number;
  /** Wall-clock timestamp (ms) of the last accepted update. */
  updatedAt: number;
  /** Zero-based index captured at update time. */
  index: number;
  /** Stable image identity (uri / require id / custom keyExtractor result). */
  itemKey?: string;
};

export type PositionUpdate = {
  index: number;
  itemKey?: string;
};

/**
 * Minimal async key/value storage contract. The default implementation is a
 * best-effort adapter around React Native AsyncStorage / localStorage with an
 * in-memory fallback, but hosts can inject their own (e.g.
 * `@react-native-async-storage/async-storage`, MMKV or a file store).
 */
export type PositionStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem?(key: string): Promise<void>;
};

export type PositionChangeReason = "update" | "load" | "reset";

export type PositionChangeMeta = {
  /** Id of the instance that produced the change (`"load"` for restores). */
  origin: string;
  reason: PositionChangeReason;
};

export type PositionChangeListener = (
  record: PositionRecord | null,
  meta: PositionChangeMeta
) => void;

/** How a stored position was resolved against the current gallery. */
export type PositionResolveMatch =
  | "key"
  | "index"
  | "clamped"
  | "default";

export type ResolvedPosition = {
  /** Guaranteed to be a valid index for the current images array. */
  index: number;
  match: PositionResolveMatch;
  itemKey?: string;
  record?: PositionRecord | null;
};

export type KeyExtractor = (
  imageSrc: ImageSource,
  index: number
) => string;

export type PositionStoreOptions = {
  /** Coalesce rapid flips into one persistence write (ms). */
  debounceMs?: number;
  /** Initial backoff for a failed write (ms), doubled on every failure. */
  retryBaseMs?: number;
  /** Maximum backoff between write retries (ms). */
  retryMaxMs?: number;
  /** Max time to wait for the initial storage read before using memory. */
  loadTimeoutMs?: number;
};
