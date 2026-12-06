/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  DEFAULT_MAX_RETRIES,
  DEFAULT_RETRY_BASE_MS,
  DEFAULT_RETRY_MAX_MS,
  deriveAlbumId,
  getImageKey,
  normalizeConcurrency,
  normalizeRadius,
} from "./keys";
import {
  PRELOAD_STATE_STORAGE_KEY,
  createEmptySnapshot,
  decodeSnapshot,
  encodeSnapshot,
  readLegacyFetchedData,
} from "./storage";
import {
  KeyExtractor,
  LegacyImportResult,
  PreloadEntryRecord,
  PreloadExecutor,
  PreloadQueueOptions,
  PreloadSnapshot,
  PreloadStorage,
  PreloadStatus,
  PreloadTarget,
  PreloadWindowInput,
} from "./types";

type PreloadJob = {
  key: string;
  target: PreloadTarget;
  status: PreloadStatus;
  priority: number;
  enqueuedAt: number;
  attempts: number;
  windowManaged: boolean;
  completion?: Promise<boolean>;
  resolveCompletion?: (succeeded: boolean) => void;
  retryTimer: ReturnType<typeof setTimeout> | null;
  error?: string;
};

const noopExecutor: PreloadExecutor = async () => true;
const DEFAULT_PERSIST_DEBOUNCE_MS = 250;

/**
 * Runtime-wide bounded prefetch scheduler.
 *
 * The queue is intentionally independent from React and React Native so it can
 * be exercised with a fake executor/storage. Every viewer window talks to the
 * same queue: the same image key has at most one queued/running/succeeded job.
 * Window updates only contain the current page plus a small radius, and jobs
 * are ordered by distance from the active page.
 */
export class ImagePreloadQueue {
  private readonly maxConcurrency: number;
  private readonly defaultRadius: number;
  private readonly retryBaseMs: number;
  private readonly retryMaxMs: number;
  private readonly maxRetries: number;
  private readonly persistDebounceMs: number;
  private readonly storage?: PreloadStorage;
  private readonly executor: PreloadExecutor;
  private readonly now: () => number;

  private readonly jobs = new Map<string, PreloadJob>();
  private waitingKeys: string[] = [];
  private activeCount = 0;
  private disposed = false;
  private hydrated = false;
  private readiness: Promise<void> | null = null;
  private snapshot: PreloadSnapshot;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private persistChain: Promise<void> = Promise.resolve();
  private readonly legacyImports = new Map<string, Promise<LegacyImportResult | null>>();

  constructor(options: PreloadQueueOptions = {}) {
    this.maxConcurrency = normalizeConcurrency(options.maxConcurrency);
    this.defaultRadius = normalizeRadius(options.radius);
    this.retryBaseMs = Math.max(0, options.retryBaseMs ?? DEFAULT_RETRY_BASE_MS);
    this.retryMaxMs = Math.max(
      this.retryBaseMs,
      options.retryMaxMs ?? DEFAULT_RETRY_MAX_MS
    );
    this.maxRetries = Math.max(0, options.maxRetries ?? DEFAULT_MAX_RETRIES);
    this.persistDebounceMs = Math.max(
      0,
      options.persistDebounceMs ?? DEFAULT_PERSIST_DEBOUNCE_MS
    );
    this.storage = options.storage;
    this.executor = options.executor ?? noopExecutor;
    this.now = options.now ?? (() => Date.now());
    this.snapshot = createEmptySnapshot(this.now());

    if (this.storage) {
      this.readiness = this.loadHydration();
    } else {
      this.hydrated = true;
    }
  }

  /** Number of native/executor requests currently in flight. */
  get activeRequestCount(): number {
    return this.activeCount;
  }

  /** Number of window jobs waiting for a concurrency slot. */
  get queuedCount(): number {
    return this.waitingKeys.length;
  }

  getStatus(key: string): PreloadStatus | undefined {
    return this.jobs.get(key)?.status;
  }

  hasSucceeded(key: string): boolean {
    return this.jobs.get(key)?.status === "succeeded";
  }

  /**
   * Record that an image rendered by `<Image>` has already loaded. This is a
   * stronger completion signal than prefetch alone and prevents recently viewed
   * pages from being requested again after a cold start.
   */
  markImageLoaded(
    imageSrc: PreloadTarget["imageSrc"],
    index: number = 0,
    keyExtractor?: KeyExtractor
  ): void {
    if (this.disposed) {
      return;
    }

    const key = getImageKey(imageSrc, index, keyExtractor);
    const existing = this.jobs.get(key);

    if (existing) {
      existing.target = { ...existing.target, imageSrc, index };
      if (existing.status === "running" || existing.status === "succeeded") {
        return;
      }
      if (existing.retryTimer) {
        clearTimeout(existing.retryTimer);
        existing.retryTimer = null;
      }
      this.waitingKeys = this.waitingKeys.filter(
        (waitingKey) => waitingKey !== key
      );
      existing.status = "succeeded";
      existing.error = undefined;
      existing.attempts = Math.max(existing.attempts, 1);
      this.resolveCompletion(existing, true);
    } else {
      const job: PreloadJob = {
        key,
        target: { key, imageSrc, index, priority: 0 },
        status: "succeeded",
        priority: 0,
        enqueuedAt: this.now(),
        attempts: 1,
        windowManaged: false,
        retryTimer: null,
      };
      this.jobs.set(key, job);
    }

    this.snapshot.entries[key] = {
      key,
      status: "succeeded",
      updatedAt: this.now(),
      attempts: this.jobs.get(key)?.attempts ?? 1,
      index,
    };
    this.schedulePersist();
  }

  /**
   * Update the active prefetch window. Calling this on every page change is
   * cheap: existing keys are deduplicated and priorities are refreshed.
   */
  async updateWindow(input: PreloadWindowInput): Promise<void> {
    if (this.disposed) {
      return;
    }

    await this.ready();
    await this.importLegacyIfNeeded(input);

    if (this.disposed) {
      return;
    }

    this.reconcileWindow(input);
    this.pump();
  }

  /** Imperatively enqueue one image with an explicit completion promise. */
  async prefetchImage(
    imageSrc: PreloadTarget["imageSrc"],
    index: number = 0,
    keyExtractor?: KeyExtractor
  ): Promise<boolean> {
    if (this.disposed) {
      return false;
    }

    await this.ready();
    const key = getImageKey(imageSrc, index, keyExtractor);
    const job = this.upsertTarget({
      key,
      imageSrc,
      index,
      priority: 0,
    }, false);

    if (job.status === "succeeded") {
      return true;
    }

    if (!job.completion) {
      job.completion = new Promise<boolean>((resolve) => {
        job.resolveCompletion = resolve;
      });
    }

    this.pump();
    return job.completion;
  }

  /** Retry failed jobs that have exhausted or passed their backoff window. */
  retryFailed(options: { force?: boolean } = {}): void {
    if (this.disposed) {
      return;
    }

    this.jobs.forEach((job) => {
      if (job.status !== "failed") {
        return;
      }
      if (job.retryTimer) {
        clearTimeout(job.retryTimer);
        job.retryTimer = null;
      }
      if (options.force) {
        job.attempts = 0;
      } else if (job.attempts > this.maxRetries) {
        return;
      }
      job.status = "queued";
      job.enqueuedAt = this.now();
      this.waitingKeys.push(job.key);
    });
    this.pump();
  }

  /** Flush the persisted fetched set. Never rejects to callers. */
  async flush(): Promise<void> {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (!this.storage) {
      return;
    }

    const snapshot: PreloadSnapshot = {
      format: 2,
      version: this.snapshot.version + 1,
      updatedAt: this.now(),
      entries: { ...this.snapshot.entries },
    };
    this.snapshot = snapshot;

    this.persistChain = this.persistChain
      .then(() =>
        this.storage!.setItem(
          PRELOAD_STATE_STORAGE_KEY,
          encodeSnapshot(snapshot)
        )
      )
      .catch(() => undefined);

    await this.persistChain;
  }

  dispose(): void {
    this.disposed = true;
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    this.jobs.forEach((job) => {
      if (job.retryTimer) {
        clearTimeout(job.retryTimer);
        job.retryTimer = null;
      }
    });
    this.jobs.clear();
    this.waitingKeys = [];
    this.legacyImports.clear();
  }

  private ready(): Promise<void> {
    return this.readiness ?? Promise.resolve();
  }

  private async loadHydration(): Promise<void> {
    let raw: string | null = null;
    try {
      raw = await this.storage!.getItem(PRELOAD_STATE_STORAGE_KEY);
    } catch {
      raw = null;
    }

    const decoded = decodeSnapshot(raw);
    if (decoded) {
      this.snapshot = decoded;
    }

    Object.keys(this.snapshot.entries).forEach((key) => {
      this.seedEntry(this.snapshot.entries[key]);
    });

    this.hydrated = true;
    this.pump();
  }

  private seedEntry(entry: PreloadEntryRecord): void {
    if (this.jobs.has(entry.key)) {
      return;
    }

    const job: PreloadJob = {
      key: entry.key,
      target: {
        key: entry.key,
        imageSrc: { uri: entry.key } as PreloadTarget["imageSrc"],
        index: entry.index ?? 0,
        priority: 0,
      },
      status: entry.status,
      priority: 0,
      enqueuedAt: this.now(),
      attempts: entry.attempts,
      windowManaged: false,
      retryTimer: null,
      error: entry.lastError,
    };
    this.jobs.set(entry.key, job);

    if (entry.status === "failed") {
      this.scheduleRetryIfNeeded(job);
    }
  }

  private async importLegacyIfNeeded(
    input: PreloadWindowInput
  ): Promise<LegacyImportResult | null> {
    if (!this.storage) {
      return null;
    }

    const albumId = input.albumId ?? deriveAlbumId(input.images, input.keyExtractor);
    const existing = this.legacyImports.get(albumId);
    if (existing) {
      return existing;
    }

    const importPromise = this.importLegacy(albumId, input);
    this.legacyImports.set(albumId, importPromise);
    return importPromise;
  }

  private async importLegacy(
    albumId: string,
    input: PreloadWindowInput
  ): Promise<LegacyImportResult> {
    const { data, readKeys } = await readLegacyFetchedData(
      this.storage!,
      input.albumId
    );

    const importedKeys = new Set<string>();
    const indexByKey = new Map<string, number>();

    data.indices.forEach((index) => {
      if (!Number.isInteger(index) || index < 0 || index >= input.images.length) {
        return;
      }
      const key = getImageKey(
        input.images[index],
        index,
        input.keyExtractor
      );
      importedKeys.add(key);
      indexByKey.set(key, index);
    });

    data.keys.forEach((key) => {
      if (key.length > 0) {
        importedKeys.add(key);
      }
    });

    importedKeys.forEach((key) => {
      const existing = this.jobs.get(key);
      if (existing?.status === "succeeded") {
        return;
      }
      if (existing?.status === "running") {
        return;
      }

      const index = indexByKey.get(key);
      const job: PreloadJob = existing ?? {
        key,
        target: {
          key,
          imageSrc: { uri: key } as PreloadTarget["imageSrc"],
          index: index ?? 0,
          priority: 0,
        },
        status: "succeeded",
        priority: 0,
        enqueuedAt: this.now(),
        attempts: 1,
        windowManaged: false,
        retryTimer: null,
      };
      job.status = "succeeded";
      job.error = undefined;
      if (job.retryTimer) {
        clearTimeout(job.retryTimer);
        job.retryTimer = null;
      }
      this.jobs.set(key, job);
      this.snapshot.entries[key] = {
        key,
        status: "succeeded",
        updatedAt: this.now(),
        attempts: job.attempts || 1,
        index,
      };
    });

    if (importedKeys.size > 0) {
      this.schedulePersist();
      await this.flush();
    }

    return {
      albumId,
      indices: data.indices,
      keys: data.keys,
      importedKeys: Array.from(importedKeys),
      readKeys,
    };
  }

  private reconcileWindow(input: PreloadWindowInput): void {
    const count = input.images.length;
    if (count === 0) {
      this.waitingKeys = this.waitingKeys.filter((key) => {
        const job = this.jobs.get(key);
        if (job?.windowManaged && job.status === "queued") {
          this.jobs.delete(key);
          return false;
        }
        return true;
      });
      return;
    }

    const radius = normalizeRadius(input.radius, this.defaultRadius);
    const currentIndex = Math.min(
      count - 1,
      Math.max(0, Math.trunc(input.currentIndex) || 0)
    );
    const startIndex = Math.max(0, currentIndex - radius);
    const endIndex = Math.min(count - 1, currentIndex + radius);
    const targetKeys = new Set<string>();

    for (let index = startIndex; index <= endIndex; index += 1) {
      const imageSrc = input.images[index];
      const key = getImageKey(imageSrc, index, input.keyExtractor);
      const target: PreloadTarget = {
        key,
        imageSrc,
        index,
        priority: Math.abs(index - currentIndex),
        albumId: input.albumId,
      };
      targetKeys.add(key);
      this.upsertTarget(target, true);
    }

    this.waitingKeys = this.waitingKeys.filter((key) => {
      const job = this.jobs.get(key);
      if (
        job?.windowManaged &&
        job.status === "queued" &&
        !targetKeys.has(key)
      ) {
        this.jobs.delete(key);
        return false;
      }
      return true;
    });
  }

  private upsertTarget(target: PreloadTarget, windowManaged: boolean): PreloadJob {
    const existing = this.jobs.get(target.key);
    if (existing) {
      existing.target = target;
      existing.priority = target.priority;
      return existing;
    }

    const job: PreloadJob = {
      key: target.key,
      target,
      status: "queued",
      priority: target.priority,
      enqueuedAt: this.now(),
      attempts: 0,
      windowManaged,
      retryTimer: null,
    };
    this.jobs.set(target.key, job);
    this.waitingKeys.push(target.key);
    return job;
  }

  private pump(): void {
    if (this.disposed || !this.hydrated) {
      return;
    }

    while (this.activeCount < this.maxConcurrency) {
      const next = this.pickNextQueuedJob();
      if (!next) {
        break;
      }
      next.status = "running";
      this.activeCount += 1;
      void this.runJob(next);
    }
  }

  private pickNextQueuedJob(): PreloadJob | null {
    let best: PreloadJob | null = null;

    this.waitingKeys.forEach((key) => {
      const job = this.jobs.get(key);
      if (!job || job.status !== "queued") {
        return;
      }
      if (
        !best ||
        job.priority < best.priority ||
        (job.priority === best.priority && job.enqueuedAt < best.enqueuedAt)
      ) {
        best = job;
      }
    });

    if (best) {
      const selectedKey = (best as PreloadJob).key;
      this.waitingKeys = this.waitingKeys.filter((key) => key !== selectedKey);
    }

    return best;
  }

  private async runJob(job: PreloadJob): Promise<void> {
    job.attempts += 1;

    try {
      await this.executor(job.target);
      if (this.disposed) {
        return;
      }

      job.status = "succeeded";
      job.error = undefined;
      job.retryTimer = null;
      this.recordTerminal(job, "succeeded");
      this.resolveCompletion(job, true);
    } catch (error) {
      if (this.disposed) {
        return;
      }

      const message = error instanceof Error ? error.message : String(error);
      job.status = "failed";
      job.error = message;
      this.recordTerminal(job, "failed", message);
      this.resolveCompletion(job, false);
      this.scheduleRetryIfNeeded(job);
    } finally {
      this.activeCount = Math.max(0, this.activeCount - 1);
      this.pump();
    }
  }

  private recordTerminal(
    job: PreloadJob,
    status: "succeeded" | "failed",
    lastError?: string
  ): void {
    const entry: PreloadEntryRecord = {
      key: job.key,
      status,
      updatedAt: this.now(),
      attempts: job.attempts,
      index: job.target.index,
      lastError: status === "failed" ? lastError : undefined,
      nextRetryAt:
        status === "failed" && job.attempts <= this.maxRetries
          ? this.now() + this.backoffDelay(job.attempts)
          : undefined,
    };
    this.snapshot.entries[job.key] = entry;
    this.schedulePersist();
  }

  private scheduleRetryIfNeeded(job: PreloadJob): void {
    if (job.retryTimer || this.disposed) {
      return;
    }
    if (job.attempts > this.maxRetries) {
      return;
    }

    const delay = this.backoffDelay(job.attempts);
    job.retryTimer = setTimeout(() => {
      job.retryTimer = null;
      if (this.disposed || job.status !== "failed") {
        return;
      }
      job.status = "queued";
      job.enqueuedAt = this.now();
      this.waitingKeys.push(job.key);
      this.pump();
    }, delay);
  }

  private backoffDelay(attempt: number): number {
    const exponent = Math.min(Math.max(0, attempt - 1), 10);
    return Math.min(this.retryBaseMs * Math.pow(2, exponent), this.retryMaxMs);
  }

  private resolveCompletion(job: PreloadJob, succeeded: boolean): void {
    if (job.resolveCompletion) {
      const resolve = job.resolveCompletion;
      job.resolveCompletion = undefined;
      job.completion = undefined;
      resolve(succeeded);
    }
  }

  private schedulePersist(): void {
    if (!this.storage || this.persistTimer) {
      return;
    }

    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.flush();
    }, this.persistDebounceMs);
  }
}
