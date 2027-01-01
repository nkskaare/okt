function offsetOf(instant: number, timeZone: string): string {
  const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(instant).find((p) => p.type === "timeZoneName")!.value;
  return name === "GMT" ? "+00:00" : name.slice(3);
}

/** UTC offset such as +01:00 for a wall-clock time in a time zone. */
function offsetAt(wallClock: string, timeZone: string): string {
  // The offset depends on the instant and the other way round, so guess and correct.
  const guess = offsetOf(Date.parse(`${wallClock}Z`), timeZone);
  return offsetOf(Date.parse(wallClock + guess), timeZone);
}

/** `start` as the spec wants it. Without a time of day it is only the date. */
export const startOf = (date: string, time: string, timeZone: string) =>
  time ? `${date}T${time}${offsetAt(`${date}T${time}`, timeZone)}` : date;

/** An instant as the spec wants it, in the time zone where it happened. */
export function instantIn(instant: Date, timeZone: string): string {
  const wallClock = new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short", timeStyle: "medium" }).format(instant).replace(" ", "T");
  return wallClock + offsetOf(instant.getTime(), timeZone);
}

export const dateIn = (now: Date, timeZone: string) => new Intl.DateTimeFormat("sv-SE", { timeZone }).format(now);

// Dates as YYYY-MM-DD, without a time zone.
const DAY = 86_400_000;
export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
export const mondayOf = (date: string) => addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));
