/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import { PositionRecord, PositionStorage } from "./types";

export const POSITION_STORAGE_PREFIX =
  "@react-native-image-viewing/position/";

export const positionStorageKey = (albumId: string): string =>
  `${POSITION_STORAGE_PREFIX}${encodeURIComponent(albumId)}`;

const RECORD_FORMAT_VERSION = 1;

export const encodeRecord = (record: PositionRecord): string =>
  JSON.stringify({
    format: RECORD_FORMAT_VERSION,
    version: record.version,
    updatedAt: record.updatedAt,
    index: record.index,
    itemKey: record.itemKey,
  });

/**
 * Parse a stored record. Corrupt / partially written / cleared payloads are
 * treated as a miss so a bad blob can never crash the gallery.
 */
export const decodeRecord = (raw: string | null | undefined): PositionRecord | null => {
  if (!raw || typeof raw !== "string") {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<PositionRecord> & {
      format?: number;
    };
    if (
      !parsed ||
      typeof parsed.index !== "number" ||
      !Number.isFinite(parsed.index) ||
      typeof parsed.version !== "number" ||
      !Number.isFinite(parsed.version)
    ) {
      return null;
    }
    return {
      version: Math.trunc(parsed.version),
      updatedAt:
        typeof parsed.updatedAt === "number" && Number.isFinite(parsed.updatedAt)
          ? parsed.updatedAt
          : 0,
      index: parsed.index,
      itemKey:
        typeof parsed.itemKey === "string" && parsed.itemKey.length > 0
          ? parsed.itemKey
          : undefined,
    };
  } catch {
    return null;
  }
};

/** In-memory storage used as the last-resort backend and for tests. */
export class MemoryStorage implements PositionStorage {
  private readonly values = new Map<string, string>();

  async getItem(key: string): Promise<string | null> {
    return this.values.has(key) ? this.values.get(key) as string : null;
  }

  async setItem(key: string, value: string): Promise<void> {
    this.values.set(key, value);
  }

  async removeItem(key: string): Promise<void> {
    this.values.delete(key);
  }

  /** Test/debug helper. */
  getRaw(key: string): string | null {
    return this.values.has(key) ? this.values.get(key) as string : null;
  }

  clear(): void {
    this.values.clear();
  }
}

/**
 * Tries several backends in order. Reads return the first non-null value;
 * writes succeed on the first backend that accepts them. The store itself
 * still retries failed writes, so this adapter is mainly useful when a host
 * wants a memory mirror behind a flaky native store.
 */
export class FallbackStorage implements PositionStorage {
  constructor(private readonly backends: PositionStorage[]) {}

  async getItem(key: string): Promise<string | null> {
    for (const backend of this.backends) {
      try {
        const value = await backend.getItem(key);
        if (value != null) {
          return value;
        }
      } catch {
        // Try the next backend.
      }
    }
    return null;
  }

  async setItem(key: string, value: string): Promise<void> {
    let lastError: unknown = null;
    for (const backend of this.backends) {
      try {
        await backend.setItem(key, value);
        return;
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new Error("All position storage backends failed");
  }

  async removeItem(key: string): Promise<void> {
    let lastError: unknown = null;
    for (const backend of this.backends) {
      if (!backend.removeItem) {
        continue;
      }
      try {
        await backend.removeItem(key);
        return;
      } catch (error) {
        lastError = error;
      }
    }
    if (lastError) {
      throw lastError instanceof Error
        ? lastError
        : new Error("Failed to remove position record");
    }
  }
}
