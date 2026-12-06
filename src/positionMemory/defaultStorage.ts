/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import { MemoryStorage } from "./storage";
import { PositionStorage } from "./types";

type AsyncStorageLike = {
  getItem: (key: string) => Promise<string | null> | string | null;
  setItem: (key: string, value: string) => Promise<void> | void;
  removeItem?: (key: string) => Promise<void> | void;
};

// The library is shipped as source-compatible ESM/CJS but must not add a hard
// dependency on @react-native-async-storage. Reach for the React Native core
// AsyncStorage (present in the supported 0.61-era runtime) through a lazy
// literal require so Metro can always resolve `react-native`; hosts on newer
// React Native can pass a custom `positionStorage` (e.g. the community
// AsyncStorage or MMKV).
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
): PositionStorage | null => {
  if (!raw || typeof raw.getItem !== "function" || typeof raw.setItem !== "function") {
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
  };
};

const getLocalStorageAdapter = (): PositionStorage | null => {
  try {
    const root = globalThis as unknown as {
      localStorage?: {
        getItem: (key: string) => string | null;
        setItem: (key: string, value: string) => void;
        removeItem: (key: string) => void;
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
        localStorage.setItem(key, value);
      },
      removeItem: async (key) => {
        try {
          localStorage.removeItem(key);
        } catch {
          // Ignore.
        }
      },
    };
  } catch {
    return null;
  }
};

/**
 * Build the best available persistence backend for the current runtime.
 * Always returns a usable storage (the in-memory backend is the final fallback),
 * so position tracking never crashes when native storage is missing, blocked
 * or cleared.
 */
export const createDefaultStorage = (): PositionStorage => {
  const reactNative = tryRequireReactNative();
  const asyncStorageAdapter = adaptAsyncStorage(reactNative?.AsyncStorage);
  if (asyncStorageAdapter) {
    return asyncStorageAdapter;
  }
  const localStorageAdapter = getLocalStorageAdapter();
  if (localStorageAdapter) {
    return localStorageAdapter;
  }
  return new MemoryStorage();
};
