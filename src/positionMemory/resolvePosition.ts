/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import { ImageSource } from "../@types";
import { getImageKey } from "./keys";
import {
  KeyExtractor,
  PositionRecord,
  ResolvedPosition,
} from "./types";

/**
 * Clamp an index into `[0, count - 1]`. Never returns an out-of-range index,
 * even for `NaN` / negative / oversized values, so the list can never be asked
 * to render a page that does not exist.
 */
export const clampIndex = (index: number, count: number): number => {
  if (Number.isNaN(index)) {
    return 0;
  }
  const integerIndex = Math.trunc(index);
  if (count <= 0) {
    return 0;
  }
  if (!Number.isFinite(integerIndex)) {
    return integerIndex > 0 ? count - 1 : 0;
  }
  if (integerIndex < 0) {
    return 0;
  }
  if (integerIndex >= count) {
    return count - 1;
  }
  return integerIndex;
};

/**
 * Turn a remembered record into a concrete, renderable index for the current
 * gallery.
 *
 * Resolution order:
 * 1. Stable `itemKey` match — the exact image survives even if the backend
 *    shortened or reordered the index.
 * 2. Numeric index still inside the current range.
 * 3. Out of range — clamp to the nearest valid edge instead of dropping the
 *    position or rendering a blank page.
 * 4. No record — use the host-provided fallback (`imageIndex` prop), clamped.
 */
export const resolvePosition = (
  record: PositionRecord | null | undefined,
  images: readonly ImageSource[],
  keyExtractor?: KeyExtractor,
  fallbackIndex = 0
): ResolvedPosition => {
  const count = images.length;
  const fallback = clampIndex(fallbackIndex, count);

  if (!record) {
    return { index: fallback, match: "default", record: null };
  }

  if (record.itemKey) {
    for (let index = 0; index < count; index += 1) {
      if (getImageKey(images[index], index, keyExtractor) === record.itemKey) {
        return {
          index,
          match: "key",
          itemKey: record.itemKey,
          record,
        };
      }
    }
  }

  if (
    Number.isInteger(record.index) &&
    record.index >= 0 &&
    record.index < count
  ) {
    return {
      index: record.index,
      match: "index",
      itemKey: record.itemKey,
      record,
    };
  }

  if (count > 0) {
    return {
      index: clampIndex(record.index, count),
      match: "clamped",
      itemKey: record.itemKey,
      record,
    };
  }

  return { index: 0, match: "clamped", itemKey: record.itemKey, record };
};

/**
 * Compare the target of a record with a proposed update so echo scroll events
 * do not produce redundant versions, broadcasts or writes.
 */
export const isSamePositionTarget = (
  record: PositionRecord | null | undefined,
  index: number,
  itemKey?: string
): boolean =>
  !!record &&
  record.index === index &&
  // A report without a key (e.g. an echo of the same settled page) must not
  // create a new version; a *changed* key at the same index still applies.
  (itemKey == null || itemKey === record.itemKey);

/**
 * Derive the settled page index from a horizontal scroll offset. Mirrors the
 * rounding rule used by the gallery pager and clamps negative offsets.
 * Returns `null` when the screen width is unknown.
 */
export const getIndexFromScrollX = (
  scrollX: number,
  screenWidth: number
): number | null => {
  if (!screenWidth || screenWidth <= 0) {
    return null;
  }
  const nextIndex = Math.round(scrollX / screenWidth);
  return nextIndex <= 0 ? 0 : nextIndex;
};
