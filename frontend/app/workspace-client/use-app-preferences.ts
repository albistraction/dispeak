"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_APP_PREFERENCES, readAppPreferences, subscribeAppPreferences, type AppPreferences } from "./app-preferences";

const serverSnapshot = () => DEFAULT_APP_PREFERENCES;
const clientSnapshot = () => readAppPreferences();

/** Preferências do aplicativo, atualizadas quando mudam nesta aba (updateAppPreferences) ou em outra (storage). */
export function useAppPreferences(): AppPreferences {
  return useSyncExternalStore(subscribeAppPreferences, clientSnapshot, serverSnapshot);
}
