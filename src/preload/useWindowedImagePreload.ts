/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import { useEffect, useMemo } from "react";
import { AppState } from "react-native";

import { ImageSource } from "../@types";
import { ImagePreloadQueue } from "./PreloadQueue";
import { getPreloadQueue } from "./registry";
import {
  KeyExtractor,
  PreloadExecutor,
  PreloadStorage,
} from "./types";
import {
  DEFAULT_PRELOAD_CONCURRENCY,
  DEFAULT_PRELOAD_RADIUS,
} from "./keys";

export type UseWindowedImagePreloadOptions = {
  enabled?: boolean;
  images: readonly ImageSource[];
  index: number;
  keyExtractor?: KeyExtractor;
  albumId?: string;
  radius?: number;
  maxConcurrency?: number;
  retryBaseMs?: number;
  retryMaxMs?: number;
  storage?: PreloadStorage;
  executor?: PreloadExecutor;
};

export const useWindowedImagePreload = ({
  enabled = true,
  images,
  index,
  keyExtractor,
  albumId,
  radius = DEFAULT_PRELOAD_RADIUS,
  maxConcurrency = DEFAULT_PRELOAD_CONCURRENCY,
  retryBaseMs,
  retryMaxMs,
  storage,
  executor,
}: UseWindowedImagePreloadOptions): ImagePreloadQueue => {
  const queue = useMemo<ImagePreloadQueue>(
    () =>
      getPreloadQueue({
        storage,
        executor,
        maxConcurrency,
        retryBaseMs,
        retryMaxMs,
        radius,
      }),
    [
      storage,
      executor,
      maxConcurrency,
      retryBaseMs,
      retryMaxMs,
      radius,
    ]
  );

  useEffect(() => {
    if (!enabled || images.length === 0) {
      return undefined;
    }

    void queue
      .updateWindow({
        albumId,
        images,
        currentIndex: index,
        radius,
        keyExtractor,
      })
      .catch(() => undefined);

    return undefined;
  }, [queue, enabled, images, index, radius, albumId, keyExtractor]);

  useEffect(() => {
    const handleAppStateChange = (nextAppState: string): void => {
      if (nextAppState === "background" || nextAppState === "inactive") {
        void queue.flush().catch(() => undefined);
      }
      if (nextAppState === "active") {
        queue.retryFailed();
      }
    };

    return () => {
      AppState.removeEventListener("change", handleAppStateChange);
    };
  }, [queue]);

  return queue;
};

export default useWindowedImagePreload;
