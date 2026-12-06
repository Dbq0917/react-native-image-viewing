/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  LegacyFetchedData,
  PreloadEntryRecord,
  PreloadSnapshot,
  PreloadStorage,
} from "./types";

export const PRELOAD_STATE_STORAGE_KEY =
  "@react-native-image-viewing/preload/state/v2";

const SNAPSHOT_FORMAT = 2;

export const LEGACY_STORAGE_KEYS = [
  "@react-native-image-viewing/prefetched",
  "@react-native-image-viewing/prefetch",
  "@react-native-image-viewing/fetched",
  "@react-native-image-viewing/preload",
  "react-native-image-viewing:fetched",
] as const;

export const legacyAlbumStorageKeys = (albumId?: string): string[] => {
  if (!albumId) {
    return [...LEGACY_STORAGE_KEYS];
  }

  const encodedAlbumId = encodeURIComponent(albumId);
  return [
    `@react-native-image-viewing/prefetch/${encodedAlbumId}`,
    `@react-native-image-viewing/prefetched/${encodedAlbumId}`,
    `@react-native-image-viewing/preload/${encodedAlbumId}`,
    `@react-native-image-viewing/position/${encodedAlbumId}`,
    `react-native-image-viewing:${encodedAlbumId}:fetched`,
    ...LEGACY_STORAGE_KEYS,
  ];
};

export const createEmptySnapshot = (now: number = Date.now()): PreloadSnapshot => ({
  format: SNAPSHOT_FORMAT,
  version: 0,
  updatedAt: now,
  entries: {},
});

export const encodeSnapshot = (snapshot: PreloadSnapshot): string =>
  JSON.stringify({
    format: SNAPSHOT_FORMAT,
    version: snapshot.version,
    updatedAt: snapshot.updatedAt,
    entries: snapshot.entries,
  });

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

export const decodeSnapshot = (
  raw: string | null | undefined
): PreloadSnapshot | null => {
  if (!raw || typeof raw !== "string") {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<PreloadSnapshot> & {
      format?: number;
    };

    if (
      !parsed ||
      parsed.format !== SNAPSHOT_FORMAT ||
      !isFiniteNumber(parsed.version) ||
      !parsed.entries ||
      typeof parsed.entries !== "object"
    ) {
      return null;
    }

    const entries: Record<string, PreloadEntryRecord> = {};
    Object.keys(parsed.entries).forEach((key) => {
      const entry = parsed.entries?.[key];
      if (!entry || typeof entry !== "object") {
        return;
      }
      if (
        entry.key !== key ||
        (entry.status !== "succeeded" && entry.status !== "failed") ||
        !isFiniteNumber(entry.updatedAt) ||
        !isFiniteNumber(entry.attempts)
      ) {
        return;
      }

      entries[key] = {
        key,
        status: entry.status,
        updatedAt: entry.updatedAt,
        attempts: Math.max(0, Math.trunc(entry.attempts)),
        index: isFiniteNumber(entry.index) ? Math.trunc(entry.index) : undefined,
        nextRetryAt: isFiniteNumber(entry.nextRetryAt)
          ? entry.nextRetryAt
          : undefined,
        lastError:
          typeof entry.lastError === "string" ? entry.lastError : undefined,
      };
    });

    return {
      format: SNAPSHOT_FORMAT,
      version: Math.max(0, Math.trunc(parsed.version)),
      updatedAt: isFiniteNumber(parsed.updatedAt) ? parsed.updatedAt : 0,
      entries,
    };
  } catch {
    return null;
  }
};

export class MemoryPreloadStorage implements PreloadStorage {
  private readonly values = new Map<string, string>();

  async getItem(key: string): Promise<string | null> {
    return this.values.has(key) ? (this.values.get(key) as string) : null;
  }

  async setItem(key: string, value: string): Promise<void> {
    this.values.set(key, value);
  }

  async removeItem(key: string): Promise<void> {
    this.values.delete(key);
  }

  getAllKeys(): string[] {
    return Array.from(this.values.keys());
  }

  getRaw(key: string): string | null {
    return this.values.has(key) ? (this.values.get(key) as string) : null;
  }

  setRaw(key: string, value: string): void {
    this.values.set(key, value);
  }

  clear(): void {
    this.values.clear();
  }
}

const classifyToken = (token: unknown): number | string | null => {
  if (typeof token === "number" && Number.isFinite(token)) {
    return Math.trunc(token);
  }
  if (typeof token === "string") {
    const trimmed = token.trim();
    if (trimmed.length === 0) {
      return null;
    }
    if (/^-?\d+$/.test(trimmed)) {
      return Number(trimmed);
    }
    return trimmed;
  }
  return null;
};

const addToken = (
  data: LegacyFetchedData,
  token: number | string | null
): void => {
  if (token === null) {
    return;
  }
  if (typeof token === "number") {
    if (!data.indices.includes(token)) {
      data.indices.push(token);
    }
    return;
  }
  if (!data.keys.includes(token)) {
    data.keys.push(token);
  }
};

const parseStringList = (value: string, data: LegacyFetchedData): void => {
  const trimmed = value.trim();
  if (!trimmed) {
    return;
  }

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      collectLegacyValue(JSON.parse(trimmed), data);
      return;
    } catch {
    }
  }

  trimmed
    .split(/[\s,;|]+/)
    .forEach((part) => addToken(data, classifyToken(part)));
};

const LEGACY_LIST_FIELDS = [
  "fetched",
  "fetchedPositions",
  "fetchedIndices",
  "positions",
  "visited",
  "visitedPositions",
  "indices",
  "keys",
  "imageKeys",
  "uris",
  "completed",
] as const;

function collectLegacyValue(value: unknown, data: LegacyFetchedData): void {
  if (value == null) {
    return;
  }
  if (typeof value === "number") {
    addToken(data, classifyToken(value));
    return;
  }
  if (typeof value === "string") {
    parseStringList(value, data);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item) => collectLegacyValue(item, data));
    return;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const hasKnownField = LEGACY_LIST_FIELDS.some((field) => field in record);
    if (hasKnownField) {
      LEGACY_LIST_FIELDS.forEach((field) => {
        if (field in record) {
          collectLegacyValue(record[field], data);
        }
      });
      return;
    }
    Object.keys(record).forEach((key) => {
      const child = record[key];
      if (typeof child === "boolean") {
        if (child) {
          addToken(data, classifyToken(key));
        }
      } else {
        collectLegacyValue(child, data);
      }
    });
  }
}

/**
 * Read the old persistence shape: a plain comma/space separated list of
 * zero-based positions (`"0,1,2"`), numeric/string arrays, or an object
 * containing one of the common fetched-list fields. Invalid payloads resolve
 * to an empty migration result instead of throwing.
 */
export const parseLegacyFetchedValue = (
  raw: string | null | undefined | unknown
): LegacyFetchedData => {
  const data: LegacyFetchedData = { indices: [], keys: [] };
  if (typeof raw === "string" || typeof raw === "number") {
    collectLegacyValue(raw, data);
  } else if (raw != null) {
    collectLegacyValue(raw, data);
  }
  return data;
};

export const readLegacyFetchedData = async (
  storage: PreloadStorage,
  albumId?: string
): Promise<{ data: LegacyFetchedData; readKeys: string[] }> => {
  const data: LegacyFetchedData = { indices: [], keys: [] };
  const readKeys: string[] = [];
  const candidateKeys = new Set<string>(legacyAlbumStorageKeys(albumId));

  if (typeof storage.getAllKeys === "function") {
    try {
      const allKeys = await storage.getAllKeys();
      allKeys.forEach((key) => {
        if (
          typeof key === "string" &&
          key !== PRELOAD_STATE_STORAGE_KEY &&
          /image|gallery|album|viewing|preload|prefetch|fetched|position|visited/i.test(
            key
          )
        ) {
          candidateKeys.add(key);
        }
      });
    } catch {}
  }

  for (const key of candidateKeys) {
    let raw: string | null = null;
    try {
      raw = await storage.getItem(key);
    } catch {
      continue;
    }
    if (raw == null || raw === "") {
      continue;
    }

    readKeys.push(key);
    const parsed = parseLegacyFetchedValue(raw);
    parsed.indices.forEach((index) => {
      if (!data.indices.includes(index)) {
        data.indices.push(index);
      }
    });
    parsed.keys.forEach((itemKey) => {
      if (!data.keys.includes(itemKey)) {
        data.keys.push(itemKey);
      }
    });
  }

  return { data, readKeys };
};
