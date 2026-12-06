/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import { ImageSource } from "../@types";
import { useWindowedImagePreload } from "../preload/useWindowedImagePreload";

/**
 * Compatibility hook for callers that used the old whole-album prefetcher.
 * It now delegates to the shared bounded window queue; pass the active index
 * when available so only the current page and nearby images are requested.
 */
const useImagePrefetch = (
  images: ImageSource[],
  currentIndex: number = 0,
  radius?: number
) => {
  useWindowedImagePreload({
    images,
    index: currentIndex,
    radius,
  });
};

export default useImagePrefetch;
