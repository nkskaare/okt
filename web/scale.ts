import type { Dimensions } from "../src/core/types.ts";
import { formatAmount } from "../src/core/units.ts";

/** How to show the numbers of one chart, all in the same unit. */
export interface Display {
  unit: string;
  /** From the stored unit to the shown one. */
  convert(value: number): number;
  /** A converted value as text, without its unit. */
  format(value: number): string;
  /** Seconds, which need ticks at 15 or 30 rather than 20 or 50. */
  time?: true;
}

export function clock(seconds: number): string {
  if (seconds < 60 && !Number.isInteger(seconds)) return String(seconds);
  const s = Math.round(seconds);
  const two = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}
export const hours = (seconds: number) => {
  const minutes = Math.round(seconds / 60);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
};
export const number = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: Math.abs(value) < 10 ? 2 : 1 });

/** `most` is the largest value, which decides between metres and kilometres. */
export function displayOf(dimension: string, showAs: string | undefined, dimensions: Dimensions, most: number): Display {
  if (dimension === "time" && !showAs) return { unit: most >= 3600 ? "h:min:s" : "min:s", convert: (v) => v, format: clock, time: true };
  const shown = showAs ?? (dimension === "distance" && most >= 1000 ? "km" : dimension === "speed" ? "km/h" : undefined);
  const { unit } = formatAmount(0, dimension, shown, dimensions);
  return { unit: unit === "per_min" ? "/min" : unit, convert: (v) => Number(formatAmount(v, dimension, shown, dimensions).text), format: number };
}

export const levelDisplay = (levels: string[]): Display => ({ unit: "", convert: (v) => v, format: (v) => levels[v] ?? "" });

export const shortDay = (date: string, year = false) => new Date(`${date.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", ...(year && { year: "numeric" }) });

/** Paces come per kilometre. Swimmers count them per 100 metres. */
export const paceIn = (sport: string) => (sport === "swimming" ? { share: 0.1, unit: "/100 m", name: "Per 100 metres" } : { share: 1, unit: "/km", name: "Per kilometre" });
