import { writePreference } from "./store";
import { HOLIDAY_PREFS_KEY, type HolidayPrefs } from "./holiday-prefs";

/** Grava a escolha de feriados neste aparelho (avisa as telas abertas). */
export function saveHolidayPrefs(prefs: HolidayPrefs): boolean {
  return writePreference(HOLIDAY_PREFS_KEY, JSON.stringify({ uf: prefs.uf, facultativos: prefs.facultativos }));
}
