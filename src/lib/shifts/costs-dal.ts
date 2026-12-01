import { getAuthenticatedUserId, throwOnError } from "@/lib/dal";
import { createClient } from "@/lib/supabase/client";
import type { ShiftCosts } from "./costs";

export async function getShiftCosts(shiftId: string): Promise<ShiftCosts | null> {
  const userId = await getAuthenticatedUserId();
  const { data, error } = await createClient().from("shift_costs")
    .select("transport, meals, deductions, nightPercent:night_percent, holidayPercent:holiday_percent, holidayMinutes:holiday_minutes")
    .eq("shift_id", shiftId).eq("user_id", userId).maybeSingle();
  if (error?.code === "PGRST205") return null;
  await throwOnError(error);
  return data;
}

export async function saveShiftCosts(shiftId: string, costs: ShiftCosts): Promise<void> {
  const userId = await getAuthenticatedUserId();
  const { error } = await createClient().from("shift_costs").upsert({
    shift_id: shiftId, user_id: userId, transport: costs.transport, meals: costs.meals,
    deductions: costs.deductions, night_percent: costs.nightPercent,
    holiday_percent: costs.holidayPercent, holiday_minutes: costs.holidayMinutes,
  }, { onConflict: "shift_id" });
  await throwOnError(error);
}
