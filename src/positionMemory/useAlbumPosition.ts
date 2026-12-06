/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Dimensions,
  NativeScrollEvent,
  NativeSyntheticEvent,
} from "react-native";

import { ImageSource } from "../@types";
import { getImageKey } from "./keys";
import {
  clampIndex,
  getIndexFromScrollX,
  resolvePosition,
} from "./resolvePosition";
import { PositionStore } from "./PositionStore";
import { getStoreForStorage } from "./storeRegistry";
import {
  KeyExtractor,
  PositionStorage,
  ResolvedPosition,
} from "./types";

const SCREEN_WIDTH = Dimensions.get("screen").width;

let instanceCounter = 0;
const nextInstanceId = (): string => {
  instanceCounter += 1;
  return `viewer-${instanceCounter}`;
};

export type ScrollToIndexFailedInfo = {
  index: number;
  highestMeasuredFrameIndex: number;
  averageItemLength: number;
};

/**
 * Structural subset of the VirtualizedList imperative API we rely on. The
 * pinned @types/react-native 0.60 declarations do not expose these methods on
 * the `VirtualizedList` ref (the upstream component itself uses @ts-ignore for
 * imperative calls), so we cast through this minimal shape.
 */
export type ListScrollHandle = {
  scrollToIndex: (params: {
    animated?: boolean;
    index: number;
    viewOffset?: number;
    viewPosition?: number;
  }) => void;
  scrollToOffset: (params: { animated?: boolean; offset: number }) => void;
};

export type UseAlbumPositionOptions = {
  /** Stable album identity; enables memory and cross-instance sync. */
  albumId?: string;
  images: ImageSource[];
  keyExtractor?: KeyExtractor;
  /** Existing controlled `imageIndex` prop — fallback / explicit jump. */
  fallbackIndex: number;
  /**
   * Restore the remembered position on open. Defaults to `true` when
   * `albumId` is provided.
   */
  restorePosition?: boolean;
  /** Custom persistence backend. */
  storage?: PositionStorage;
  /** Override the coordinator (mainly for tests). */
  store?: PositionStore;
  /** Called after a remembered position is resolved (incl. clamping/key match). */
  onPositionRestored?: (resolved: ResolvedPosition) => void;
};

export type AlbumPositionController = {
  /** Current page index (drives header/footer and `onImageIndexChange`). */
  index: number;
  /** Safe index for `VirtualizedList.initialScrollIndex`. */
  initialIndex: number;
  /** Attach to `VirtualizedList.onMomentumScrollEnd`. */
  onScrollEnd: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  /** Attach to `VirtualizedList.ref` (structurally typed imperative handle). */
  listRef: React.RefObject<ListScrollHandle>;
  /** Attach to `VirtualizedList.onScrollToIndexFailed`. */
  onScrollToIndexFailed: (info: ScrollToIndexFailedInfo) => void;
};

export const useAlbumPosition = ({
  albumId,
  images,
  keyExtractor,
  fallbackIndex,
  restorePosition,
  storage,
  store: storeOverride,
  onPositionRestored,
}: UseAlbumPositionOptions): AlbumPositionController => {
  const instanceIdRef = useRef<string>(nextInstanceId());
  const store = useMemo<PositionStore>(
    () => storeOverride ?? getStoreForStorage(storage),
    [storeOverride, storage]
  );

  const imagesRef = useRef(images);
  imagesRef.current = images;
  const keyExtractorRef = useRef(keyExtractor);
  keyExtractorRef.current = keyExtractor;
  const fallbackIndexRef = useRef(fallbackIndex);
  fallbackIndexRef.current = fallbackIndex;
  const onRestoredRef = useRef(onPositionRestored);
  onRestoredRef.current = onPositionRestored;

  const shouldRestore = Boolean(albumId) && restorePosition !== false;

  const listRef = useRef<ListScrollHandle | null>(null);

  const getScrollHandle = useCallback(
    (): ListScrollHandle | null => listRef.current,
    []
  );

  // Compute the first-frame index synchronously from the shared in-memory
  // record. This is what makes re-entry and cross-page sync land on the right
  // page without a blank first frame; async storage loads refine it below.
  const initialResolutionRef = useRef<ResolvedPosition | null>(null);
  if (initialResolutionRef.current === null) {
    const fallback = clampIndex(fallbackIndex, images.length);
    if (!shouldRestore || !albumId) {
      initialResolutionRef.current = { index: fallback, match: "default" };
    } else {
      initialResolutionRef.current = resolvePosition(
        store.peek(albumId),
        images,
        keyExtractor,
        fallback
      );
    }
  }
  const initialIndex = initialResolutionRef.current.index;

  const [index, setIndex] = useState<number>(initialIndex);
  const indexRef = useRef(index);
  indexRef.current = index;

  const scrollToIndexSafe = useCallback((target: number) => {
    const count = imagesRef.current.length;
    const safeIndex = clampIndex(target, count);
    const list = getScrollHandle();
    if (!list) {
      return;
    }
    try {
      list.scrollToIndex({
        index: safeIndex,
        animated: false,
        viewPosition: 0,
      });
    } catch {
      try {
        list.scrollToOffset({ offset: safeIndex * SCREEN_WIDTH, animated: false });
      } catch {
        // The list will keep its current page; state is already correct.
      }
    }
  }, [getScrollHandle]);

  const applyResolved = useCallback(
    (resolved: ResolvedPosition) => {
      setIndex((current) => (current === resolved.index ? current : resolved.index));
      indexRef.current = resolved.index;
      scrollToIndexSafe(resolved.index);
      if (resolved.match !== "default" && onRestoredRef.current) {
        try {
          onRestoredRef.current(resolved);
        } catch {
          // Host callback must not break the gallery.
        }
      }
    },
    [scrollToIndexSafe]
  );

  const commitIndex = useCallback(
    (next: number) => {
      const count = imagesRef.current.length;
      const safeIndex = clampIndex(next, count);
      if (indexRef.current !== safeIndex) {
        indexRef.current = safeIndex;
        setIndex(safeIndex);
      }
      if (albumId) {
        const image = imagesRef.current[safeIndex];
        const itemKey =
          image != null
            ? getImageKey(image, safeIndex, keyExtractorRef.current)
            : undefined;
        store.update(albumId, { index: safeIndex, itemKey }, {
          origin: instanceIdRef.current,
        });
      }
    },
    [albumId, store]
  );

  // Subscribe to the shared store and load persisted state once per album.
  useEffect(() => {
    if (!albumId) {
      return undefined;
    }
    let cancelled = false;

    const unsubscribe = store.subscribe(albumId, (record, meta) => {
      if (meta.origin === instanceIdRef.current) {
        return;
      }
      const resolved = resolvePosition(
        record,
        imagesRef.current,
        keyExtractorRef.current,
        fallbackIndexRef.current
      );
      applyResolved(resolved);
    });

    void store.load(albumId).then((record) => {
      if (cancelled || !record) {
        return;
      }
      const resolved = resolvePosition(
        store.peek(albumId),
        imagesRef.current,
        keyExtractorRef.current,
        fallbackIndexRef.current
      );
      applyResolved(resolved);
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [albumId, store, applyResolved]);

  // An explicit `imageIndex` prop change while the viewer stays mounted is an
  // external jump command (the old key-remount behavior, without remounting).
  const firstPropRunRef = useRef(true);
  useEffect(() => {
    if (firstPropRunRef.current) {
      firstPropRunRef.current = false;
      return;
    }
    const safeIndex = clampIndex(fallbackIndex, images.length);
    if (safeIndex !== indexRef.current) {
      commitIndex(safeIndex);
      scrollToIndexSafe(safeIndex);
    }
  }, [fallbackIndex, images.length, commitIndex, scrollToIndexSafe, images]);

  // The gallery data can be replaced (e.g. a shorter backend index) while the
  // viewer is open. Re-resolve the remembered position and correct the list so
  // an out-of-range old index can never leave the screen blank.
  useEffect(() => {
    const count = images.length;
    if (!albumId) {
      const safeIndex = clampIndex(indexRef.current, count);
      if (safeIndex !== indexRef.current) {
        indexRef.current = safeIndex;
        setIndex(safeIndex);
        scrollToIndexSafe(safeIndex);
      }
      return;
    }
    const resolved = resolvePosition(
      store.peek(albumId),
      images,
      keyExtractor,
      fallbackIndex
    );
    if (resolved.index !== indexRef.current) {
      applyResolved(resolved);
    }
  }, [images, images.length, albumId, store, keyExtractor, fallbackIndex, applyResolved, scrollToIndexSafe]);

  const onScrollEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const scrollX = event.nativeEvent.contentOffset.x;
      const nextIndex = getIndexFromScrollX(scrollX, SCREEN_WIDTH);
      if (nextIndex === null) {
        return;
      }
      commitIndex(nextIndex);
    },
    [commitIndex]
  );

  const onScrollToIndexFailed = useCallback(
    (info: ScrollToIndexFailedInfo) => {
      try {
        getScrollHandle()?.scrollToOffset({
          offset: info.index * SCREEN_WIDTH,
          animated: false,
        });
      } catch {
        // Ignore; the next correction will retry.
      }
    },
    [getScrollHandle]
  );

  return {
    index,
    initialIndex,
    onScrollEnd,
    listRef,
    onScrollToIndexFailed,
  };
};

export default useAlbumPosition;
