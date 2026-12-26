/** Dellivery works in India time. Re-attempts are today to 3 days ahead, never on Sunday. */
export function istDate(now: Date): string {
  return now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); // YYYY-MM-DD
}

export function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function weekday(ymd: string): number {
  return new Date(`${ymd}T00:00:00Z`).getUTCDay(); // 0 = Sunday
}

/** Turn an offset (0..3) into a bookable date. Sunday moves to Monday. */
export function resolveDate(now: Date, offset: number): { date: string; shifted: boolean } {
  let date = addDays(istDate(now), offset);
  let shifted = false;
  if (weekday(date) === 0) {
    date = addDays(date, 1);
    shifted = true;
  }
  return { date, shifted };
}

/**
 * Turns a requested weekday (0 = Sunday .. 6 = Saturday) into a day offset relative to today (IST),
 * clamped to the bookable window (0..3 days ahead) only when inside range.
 * Returns undefined if the requested weekday is more than 3 days away.
 */
export function resolveWeekdayOffset(now: Date, targetDow: number): number | undefined {
  const todayDow = weekday(istDate(now));
  const diff = (targetDow - todayDow + 7) % 7;
  if (diff <= 3) return diff;
  return undefined;
}
