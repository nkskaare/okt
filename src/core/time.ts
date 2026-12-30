/** UTC offset such as +01:00 for a wall-clock time in a time zone. */
function offsetAt(wallClock: string, timeZone: string): string {
  const format = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" });
  const at = (instant: number) => {
    const name = format.formatToParts(instant).find((p) => p.type === "timeZoneName")!.value;
    return name === "GMT" ? "+00:00" : name.slice(3);
  };
  // The offset depends on the instant and the other way round, so guess and correct.
  const guess = at(Date.parse(`${wallClock}Z`));
  return at(Date.parse(wallClock + guess));
}

/** `start` as the spec wants it. Without a time of day it is only the date. */
export const startOf = (date: string, time: string, timeZone: string) =>
  time ? `${date}T${time}${offsetAt(`${date}T${time}`, timeZone)}` : date;

export const dateIn = (now: Date, timeZone: string) => new Intl.DateTimeFormat("sv-SE", { timeZone }).format(now);
