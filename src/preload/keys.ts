/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import { ImageSource } from "../@types";
import { KeyExtractor } from "./types";

export const DEFAULT_PRELOAD_RADIUS = 2;
export const DEFAULT_PRELOAD_CONCURRENCY = 3;
export const DEFAULT_RETRY_BASE_MS = 1000;
export const DEFAULT_RETRY_MAX_MS = 30000;
export const DEFAULT_MAX_RETRIES = 5;

export const defaultKeyExtractor: KeyExtractor = (imageSrc, index) => {
  if (typeof imageSrc === "number") {
    return `${imageSrc}`;
  }

  const uri = (imageSrc as { uri?: unknown } | null | undefined)?.uri;
  if (typeof uri === "string" && uri.length > 0) {
    return uri;
  }
  if (uri != null) {
    return String(uri);
  }

  return `image-${index}`;
};

export const getImageKey = (
  imageSrc: ImageSource,
  index: number,
  keyExtractor?: KeyExtractor
): string =>
  keyExtractor ? keyExtractor(imageSrc, index) : defaultKeyExtractor(imageSrc, index);

export const normalizeRadius = (
  radius: number | undefined,
  fallback: number = DEFAULT_PRELOAD_RADIUS
): number => {
  if (typeof radius !== "number" || !Number.isFinite(radius)) {
    return fallback;
  }
  return Math.max(0, Math.trunc(radius));
};

export const normalizeConcurrency = (
  concurrency: number | undefined,
  fallback: number = DEFAULT_PRELOAD_CONCURRENCY
): number => {
  if (
    typeof concurrency !== "number" ||
    !Number.isFinite(concurrency) ||
    concurrency < 1
  ) {
    return fallback;
  }
  return Math.min(Math.trunc(concurrency), 8);
};

export const deriveAlbumId = (
  images: readonly ImageSource[],
  keyExtractor?: KeyExtractor
): string => {
  const keys = images.map((image, index) => getImageKey(image, index, keyExtractor));
  const signature = keys.join("\n");
  let hash = 2166136261;

  for (let index = 0; index < signature.length; index += 1) {
    hash ^= signature.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return `derived-${images.length}-${(hash >>> 0).toString(16)}`;
};
