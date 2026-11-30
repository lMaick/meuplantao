"use client";

import { useMemo, useSyncExternalStore } from "react";
import { readPreference, subscribePreferences } from "./store";
import { HOLIDAY_PREFS_KEY, parseHolidayPrefs, type HolidayPrefs } from "./holiday-prefs";
import { PROFILE_PHOTO_KEY } from "./photo";

const serverNull = () => null;

/** Foto do perfil guardada neste aparelho (data URL) ou `null`. */
export function useProfilePhoto(): string | null {
  return useSyncExternalStore(subscribePreferences, () => readPreference(PROFILE_PHOTO_KEY), serverNull);
}

/** Feriados escolhidos para a agenda (estado e pontos facultativos). */
export function useHolidayPrefs(): HolidayPrefs {
  const raw = useSyncExternalStore(subscribePreferences, () => readPreference(HOLIDAY_PREFS_KEY), serverNull);
  return useMemo(() => parseHolidayPrefs(raw), [raw]);
}
