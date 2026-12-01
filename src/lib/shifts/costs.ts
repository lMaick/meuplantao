export type ShiftCosts = {
  transport: number;
  meals: number;
  deductions: number;
  nightPercent: number;
  holidayPercent: number;
  holidayMinutes: number;
};

export const EMPTY_SHIFT_COSTS: ShiftCosts = {
  transport: 0, meals: 0, deductions: 0, nightPercent: 0, holidayPercent: 0, holidayMinutes: 0,
};

function minutes(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

/** Estimativa do contrato, com horas de relógio e arredondamento por adicional. */
export function calculateShiftCosts(base: number, start: string, end: string, costs: ShiftCosts) {
  const from = minutes(start);
  let until = minutes(end);
  if (until <= from) until += 1440;
  const durationMinutes = until - from;
  const overlap = (a: number, b: number) => Math.max(0, Math.min(until, b) - Math.max(from, a));
  const nightMinutes = overlap(0, 300) + overlap(1320, 1740) + overlap(2760, 2880);
  const cents = Math.round(base * 100);
  const bonus = (eligible: number, percent: number) =>
    Math.round(cents * (Math.min(eligible, durationMinutes) / durationMinutes) * percent / 100);
  const night = bonus(nightMinutes, costs.nightPercent);
  const holiday = bonus(costs.holidayMinutes, costs.holidayPercent);
  const expenses = [costs.transport, costs.meals, costs.deductions]
    .reduce((sum, value) => sum + Math.round(value * 100), 0);
  return {
    durationMinutes, nightMinutes, nightBonus: night / 100, holidayBonus: holiday / 100,
    totalCosts: expenses / 100, net: (cents + night + holiday - expenses) / 100,
  };
}
