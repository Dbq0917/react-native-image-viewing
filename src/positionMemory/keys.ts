/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import { ImageSource } from "../@types";
import { KeyExtractor } from "./types";

/**
 * Stable identity for an image. This must stay in sync with the
 * `keyExtractor` used by the `VirtualizedList` so a remembered `itemKey` can
 * be found again after the gallery is reordered or shortened.
 */
export const defaultKeyExtractor: KeyExtractor = (imageSrc, index) => {
  if (typeof imageSrc === "number") {
    return `${imageSrc}`;
  }
  const uri = (imageSrc as { uri?: string } | null | undefined)?.uri;
  return typeof uri === "string" && uri.length > 0 ? uri : `image-${index}`;
};

export const getImageKey = (
  imageSrc: ImageSource,
  index: number,
  keyExtractor?: KeyExtractor
): string =>
  keyExtractor ? keyExtractor(imageSrc, index) : defaultKeyExtractor(imageSrc, index);
