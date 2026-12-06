/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  PositionChangeReason,
  PositionChangeListener,
  PositionRecord,
  PositionStorage,
  PositionStoreOptions,
  PositionUpdate,
} from "./types";
import {
  MemoryStorage,
  decodeRecord,
  encodeRecord,
  positionStorageKey,
} from "./storage";
import { isSamePositionTarget } from "./resolvePosition";

const DEFAULT_OPTIONS: Required<PositionStoreOptions> = {
  debounceMs: 250,
  retryBaseMs: 200,
  retryMaxMs: 4000,
  loadTimeoutMs: 1500,
};

type AlbumEntry = {
  record: PositionRecord | null;
  listeners: Set<PositionChangeListener>;
  loaded: boolean;
  loadPromise: Promise<PositionRecord | null> | null;
  debounceTimer: ReturnType<typeof setTimeout> | null;
  retryTimer: ReturnType<typeof setTimeout> | null;
  writeChain: Promise<void>;
  consecutiveWriteFailures: number;
  localMutations: number;
};

const createAlbumEntry = (): AlbumEntry => ({
  record: null,
  listeners: new Set<PositionChangeListener>(),
  loaded: false,
  loadPromise: null,
  debounceTimer: null,
  retryTimer: null,
  writeChain: Promise.resolve(),
  consecutiveWriteFailures: 0,
  localMutations: 0,
});

const withTimeout = <T>(promise: Promise<T>, timeoutMs: number): Promise<T | null> =>
  new Promise<T | null>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(null);
    }, timeoutMs);
    promise.then(
      (value) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(null);
      }
    );
  });

/**
 * Runtime-wide coordinator for album positions.
 *
 * One store (and one entry per `albumId`) is shared by every viewer instance
 * in the app, so two pages showing the same album observe each other's moves
 * immediately. All updates funnel through `update`, which keeps the in-memory
 * record authoritative, bumps a monotonic version and broadcasts to
 * subscribers. Persistence is coalesced to the latest record and writes are
 * retried with backoff: a rejected first write (or a cleared storage) never
 * disables memory tracking and stale snapshots can never overwrite a newer
 * position because only the current record is ever serialized.
 */
export class PositionStore {
  private readonly entries = new Map<string, AlbumEntry>();
  private readonly storage: PositionStorage;
  private readonly options: Required<PositionStoreOptions>;

  constructor(storage?: PositionStorage, options?: PositionStoreOptions) {
    this.storage = storage ?? new MemoryStorage();
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  private ensureEntry(albumId: string): AlbumEntry {
    let entry = this.entries.get(albumId);
    if (!entry) {
      entry = createAlbumEntry();
      this.entries.set(albumId, entry);
    }
    return entry;
  }

  /** Synchronous current record — safe to use during first render. */
  peek(albumId: string): PositionRecord | null {
    return this.entries.get(albumId)?.record ?? null;
  }

  /**
   * Subscribe to position changes for an album. The returned unsubscribe
   * function only removes the listener; the shared record is never deleted on
   * unmount/close, so a surviving page keeps the shared position.
   */
  subscribe(
    albumId: string,
    listener: PositionChangeListener
  ): () => void {
    const entry = this.ensureEntry(albumId);
    entry.listeners.add(listener);
    return () => {
      entry.listeners.delete(listener);
    };
  }

  private emit(
    albumId: string,
    record: PositionRecord | null,
    meta: { origin: string; reason: PositionChangeReason }
  ): void {
    const entry = this.entries.get(albumId);
    if (!entry) {
      return;
    }
    entry.listeners.forEach((listener) => {
      try {
        listener(record, meta);
      } catch {
        // A broken listener must not affect position tracking.
      }
    });
  }

  /**
   * Load the persisted record once per album. The in-memory record always wins
   * when this runtime already has a newer user move, so a slow/stale disk read
   * cannot roll the position back. Storage errors and timeouts resolve to the
   * current memory state instead of throwing.
   */
  async load(albumId: string): Promise<PositionRecord | null> {
    const entry = this.ensureEntry(albumId);
    if (entry.loaded) {
      return entry.record;
    }
    if (entry.loadPromise) {
      return entry.loadPromise;
    }

    entry.loadPromise = (async () => {
      let raw: string | null = null;
      try {
        raw = await withTimeout(
          Promise.resolve().then(() =>
            this.storage.getItem(positionStorageKey(albumId))
          ),
          this.options.loadTimeoutMs
        );
      } catch {
        raw = null;
      }
      entry.loaded = true;

      const disk = decodeRecord(raw);
      if (!disk) {
        return entry.record;
      }

      const memory = entry.record;
      const memoryIsNewer =
        !!memory &&
        (entry.localMutations > 0 || disk.version <= memory.version);

      if (memoryIsNewer) {
        // Disk is stale (or the read landed after a fresh user move): keep the
        // live position and repair the persisted copy.
        this.scheduleWrite(albumId, this.options.debounceMs);
        return memory;
      }

      entry.record = disk;
      this.emit(albumId, disk, { origin: "load", reason: "load" });
      return disk;
    })();

    return entry.loadPromise;
  }

  /**
   * Accept a new position from a viewer instance. This is the only mutating
   * write path for positions.
   */
  update(
    albumId: string,
    update: PositionUpdate,
    meta: { origin?: string } = {}
  ): PositionRecord {
    const entry = this.ensureEntry(albumId);
    const index = Number.isFinite(update.index)
      ? Math.trunc(update.index)
      : 0;
    const itemKey =
      typeof update.itemKey === "string" && update.itemKey.length > 0
        ? update.itemKey
        : undefined;

    if (isSamePositionTarget(entry.record, index, itemKey)) {
      return entry.record as PositionRecord;
    }

    const record: PositionRecord = {
      version: (entry.record?.version ?? 0) + 1,
      updatedAt: Date.now(),
      index: index < 0 ? 0 : index,
      itemKey,
    };

    entry.record = record;
    entry.localMutations += 1;

    this.emit(albumId, record, {
      origin: meta.origin || "unknown",
      reason: "update",
    });
    this.scheduleWrite(albumId, this.options.debounceMs);
    return record;
  }

  /**
   * Immediately serialize the latest record. Used when the viewer closes or
   * the app backgrounds, so the last settled page is not lost to debouncing.
   * Never throws to callers; failures are retried in the background.
   */
  async flush(albumId: string): Promise<void> {
    const entry = this.ensureEntry(albumId);
    if (entry.debounceTimer) {
      clearTimeout(entry.debounceTimer);
      entry.debounceTimer = null;
    }
    if (entry.retryTimer) {
      clearTimeout(entry.retryTimer);
      entry.retryTimer = null;
    }

    entry.writeChain = entry.writeChain
      .then(() => this.writeLatest(albumId, entry))
      .catch(() => undefined);
    await entry.writeChain;
  }

  /** Flush every album (e.g. app backgrounding). */
  async flushAll(): Promise<void> {
    await Promise.all(
      Array.from(this.entries.keys()).map((albumId) => this.flush(albumId))
    );
  }

  /** Remove all memory and persisted data for an album. */
  async clear(albumId: string): Promise<void> {
    const entry = this.ensureEntry(albumId);
    if (entry.debounceTimer) {
      clearTimeout(entry.debounceTimer);
      entry.debounceTimer = null;
    }
    if (entry.retryTimer) {
      clearTimeout(entry.retryTimer);
      entry.retryTimer = null;
    }
    entry.record = null;
    entry.loaded = false;
    entry.loadPromise = null;
    entry.consecutiveWriteFailures = 0;
    entry.localMutations = 0;
    this.emit(albumId, null, { origin: "host", reason: "reset" });
    if (this.storage.removeItem) {
      try {
        await this.storage.removeItem(positionStorageKey(albumId));
      } catch {
        // Clearing is best-effort.
      }
    }
  }

  /** Cancel all pending timers (mainly for tests / teardown). */
  dispose(): void {
    this.entries.forEach((entry) => {
      if (entry.debounceTimer) {
        clearTimeout(entry.debounceTimer);
      }
      if (entry.retryTimer) {
        clearTimeout(entry.retryTimer);
      }
      entry.listeners.clear();
    });
    this.entries.clear();
  }

  private scheduleWrite(albumId: string, delayMs: number): void {
    const entry = this.ensureEntry(albumId);
    if (entry.debounceTimer) {
      clearTimeout(entry.debounceTimer);
    }
    entry.debounceTimer = setTimeout(() => {
      entry.debounceTimer = null;
      void this.flush(albumId);
    }, delayMs);
  }

  private async writeLatest(
    albumId: string,
    entry: AlbumEntry
  ): Promise<void> {
    const record = entry.record;
    if (!record) {
      return;
    }
    try {
      await this.storage.setItem(
        positionStorageKey(albumId),
        encodeRecord(record)
      );
      entry.consecutiveWriteFailures = 0;
    } catch (error) {
      entry.consecutiveWriteFailures += 1;
      const attempt = entry.consecutiveWriteFailures;
      const backoff = Math.min(
        this.options.retryBaseMs * Math.pow(2, attempt - 1),
        this.options.retryMaxMs
      );
      entry.retryTimer = setTimeout(() => {
        entry.retryTimer = null;
        void this.flush(albumId);
      }, backoff);
      // Re-throw so the chained flush promise reflects the failure; the chain
      // itself has a rejection handler attached by `flush`.
      throw error;
    }
  }
}
