/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import { ImageSource } from "../@types";

export type KeyExtractor = (
  imageSrc: ImageSource,
  index: number
) => string;

export type PreloadStorage = {
  getItem(key: string): Promise<string | null> | string | null;
  setItem(key: string, value: string): Promise<void> | void;
  removeItem?(key: string): Promise<void> | void;
  getAllKeys?(): Promise<string[]> | string[];
};

export type PreloadStatus = "queued" | "running" | "succeeded" | "failed";

export type PreloadEntryStatus = "succeeded" | "failed";

export type PreloadEntryRecord = {
  key: string;
  status: PreloadEntryStatus;
  updatedAt: number;
  attempts: number;
  index?: number;
  nextRetryAt?: number;
  lastError?: string;
};

export type PreloadSnapshot = {
  format: 2;
  version: number;
  updatedAt: number;
  entries: Record<string, PreloadEntryRecord>;
};

export type PreloadTarget = {
  key: string;
  imageSrc: ImageSource;
  index: number;
  priority: number;
  albumId?: string;
};

export type PreloadExecutor = (
  target: PreloadTarget
) => Promise<unknown> | unknown;

export type PreloadWindowInput = {
  albumId?: string;
  images: readonly ImageSource[];
  currentIndex: number;
  radius?: number;
  keyExtractor?: KeyExtractor;
};

export type PreloadQueueOptions = {
  maxConcurrency?: number;
  radius?: number;
  retryBaseMs?: number;
  retryMaxMs?: number;
  maxRetries?: number;
  persistDebounceMs?: number;
  storage?: PreloadStorage;
  executor?: PreloadExecutor;
  now?: () => number;
};

export type LegacyFetchedData = {
  indices: number[];
  keys: string[];
};

export type LegacyImportResult = {
  albumId: string;
  indices: number[];
  keys: string[];
  importedKeys: string[];
  readKeys: string[];
};
