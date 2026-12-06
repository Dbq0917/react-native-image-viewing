/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import { MemoryPreloadStorage } from "./storage";
import { PreloadStorage } from "./types";

type AsyncStorageLike = {
  getItem: (key: string) => Promise<string | null> | string | null;
  setItem: (key: string, value: string) => Promise<void> | void;
  removeItem?: (key: string) => Promise<void> | void;
  getAllKeys?: () => Promise<readonly string[]> | readonly string[];
};

declare const require: (moduleId: string) => any;

const tryRequireReactNative = (): { AsyncStorage?: AsyncStorageLike } | null => {
  try {
    return require("react-native") as { AsyncStorage?: AsyncStorageLike };
  } catch {
    return null;
  }
};

const adaptAsyncStorage = (
  raw: AsyncStorageLike | undefined
): PreloadStorage | null => {
  if (
    !raw ||
    typeof raw.getItem !== "function" ||
    typeof raw.setItem !== "function"
  ) {
    return null;
  }

  return {
    getItem: async (key) => {
      const value = await raw.getItem(key);
      return value == null ? null : String(value);
    },
    setItem: async (key, value) => {
      await raw.setItem(key, value);
    },
    removeItem: raw.removeItem
      ? async (key) => {
          await raw.removeItem!(key);
        }
      : undefined,
    getAllKeys: raw.getAllKeys
      ? async () => {
          const keys = await raw.getAllKeys!();
          return Array.from(keys).map((key) => String(key));
        }
      : undefined,
  };
};

const getLocalStorageAdapter = (): PreloadStorage | null => {
  try {
    const root = globalThis as unknown as {
      localStorage?: {
        getItem: (key: string) => string | null;
        setItem: (key: string, value: string) => void;
        removeItem: (key: string) => void;
        length: number;
        key: (index: number) => string | null;
      };
    };
    const localStorage = root.localStorage;
    if (
      !localStorage ||
      typeof localStorage.getItem !== "function" ||
      typeof localStorage.setItem !== "function"
    ) {
      return null;
    }

    return {
      getItem: async (key) => {
        try {
          const value = localStorage.getItem(key);
          return value == null ? null : String(value);
        } catch {
          return null;
        }
      },
      setItem: async (key, value) => {
        try {
          localStorage.setItem(key, value);
        } catch (error) {
          throw error;
        }
      },
      removeItem: async (key) => {
        try {
          localStorage.removeItem(key);
        } catch {
        }
      },
      getAllKeys: async () => {
        const keys: string[] = [];
        for (let index = 0; index < localStorage.length; index += 1) {
          const key = localStorage.key(index);
          if (key) {
            keys.push(key);
          }
        }
        return keys;
      },
    };
  } catch {
    return null;
  }
};

/**
 * Pick the best persistence backend without adding a hard dependency on a
 * particular AsyncStorage package. The in-memory backend guarantees that
 * preloading and paging keep working when storage is unavailable or full.
 */
export const createDefaultPreloadStorage = (): PreloadStorage => {
  const reactNative = tryRequireReactNative();
  const asyncStorageAdapter = adaptAsyncStorage(reactNative?.AsyncStorage);
  if (asyncStorageAdapter) {
    return asyncStorageAdapter;
  }

  const localStorageAdapter = getLocalStorageAdapter();
  if (localStorageAdapter) {
    return localStorageAdapter;
  }

  return new MemoryPreloadStorage();
};
