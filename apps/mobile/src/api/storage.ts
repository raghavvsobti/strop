import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

/**
 * Tokens live in the device keychain on iOS and Android, and in browser storage on web.
 * If the keychain refuses (an unsigned test build has no keychain entitlement), the value
 * is kept in memory for this session instead of failing sign-in.
 */
const memory = new Map<string, string>();

export const storage = {
  async get(key: string): Promise<string | null> {
    if (Platform.OS === "web") {
      try {
        return globalThis.localStorage?.getItem(key) ?? null;
      } catch {
        return null;
      }
    }
    try {
      return (await SecureStore.getItemAsync(key)) ?? memory.get(key) ?? null;
    } catch {
      return memory.get(key) ?? null;
    }
  },
  async set(key: string, value: string | null): Promise<void> {
    if (Platform.OS === "web") {
      try {
        if (value === null) globalThis.localStorage?.removeItem(key);
        else globalThis.localStorage?.setItem(key, value);
      } catch {
        /* private mode: session-only */
      }
      return;
    }
    if (value === null) memory.delete(key);
    else memory.set(key, value);
    try {
      if (value === null) await SecureStore.deleteItemAsync(key);
      else await SecureStore.setItemAsync(key, value);
    } catch (e) {
      console.warn("Keychain unavailable, keeping the session in memory", e);
    }
  },
};
