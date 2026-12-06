/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import { Image, ImageURISource } from "react-native";

import { PreloadExecutor } from "./types";

/**
 * Default network prefetch adapter. Bundled numeric sources are already part
 * of the app and do not need a network request; URI sources are handed to
 * React Native's native image prefetcher.
 */
export const nativePreloadExecutor: PreloadExecutor = async (target) => {
  const { imageSrc } = target;

  if (typeof imageSrc === "number") {
    return true;
  }

  const uri = (imageSrc as ImageURISource | null | undefined)?.uri;
  if (!uri) {
    return true;
  }

  const prefetch = (Image as unknown as {
    prefetch?: (uri: string) => Promise<boolean> | boolean;
  }).prefetch;

  if (typeof prefetch !== "function") {
    return true;
  }

  const result = await prefetch.call(Image, uri);
  return result !== false;
};
