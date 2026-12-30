import type { Dimensions } from "../src/core/types.ts";
import { formatAmount } from "../src/core/units.ts";

/** How to show the numbers of one chart, all in the same unit. */
export interface Display {
  unit: string;
  /** From the stored unit to the shown one. */
  convert(value: number): number;
  /** A converted value as text, without its unit. */
  format(value: number): string;
  ticks(low: number, high: number, count: number): number[];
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

const TIME_STEPS = [1, 2, 5, 10, 15, 20, 30, 60, 120, 300, 600, 900, 1200, 1800, 3600, 7200, 14400, 21600, 43200, 86400];
function multiples(step: number, low: number, high: number): number[] {
  const ticks: number[] = [];
  for (let i = Math.ceil(low / step - 1e-9); i * step <= high + step * 1e-9; i++) ticks.push(Number((i * step).toPrecision(12)));
  return ticks;
}
export function niceTicks(low: number, high: number, count: number): number[] {
  if (!(high > low)) return [low];
  const rough = (high - low) / count;
  const size = 10 ** Math.floor(Math.log10(rough));
  return multiples([1, 2, 5, 10].find((n) => n * size >= rough)! * size, low, high);
}
export function timeTicks(low: number, high: number, count: number): number[] {
  if (!(high > low)) return [low];
  return multiples(TIME_STEPS.find((s) => s >= (high - low) / count) ?? 86400 * Math.ceil((high - low) / count / 86400), low, high);
}

/** `most` is the largest value, which decides between metres and kilometres. */
export function displayOf(dimension: string, showAs: string | undefined, dimensions: Dimensions, most: number): Display {
  if (dimension === "time" && !showAs) return { unit: most >= 3600 ? "h:min:s" : "min:s", convert: (v) => v, format: clock, ticks: timeTicks };
  const shown = showAs ?? (dimension === "distance" && most >= 1000 ? "km" : dimension === "speed" ? "km/h" : undefined);
  const { unit } = formatAmount(0, dimension, shown, dimensions);
  return { unit: unit === "per_min" ? "/min" : unit, convert: (v) => Number(formatAmount(v, dimension, shown, dimensions).text), format: number, ticks: niceTicks };
}

export const levelDisplay = (levels: string[]): Display => ({
  unit: "", convert: (v) => v, format: (v) => levels[v] ?? "",
  ticks: (low, high, count) => multiples(Math.max(1, Math.ceil((high - low) / count)), Math.max(0, low), Math.min(levels.length - 1, high)),
});

export const shortDay = (date: string, year = false) => new Date(`${date.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", ...(year && { year: "numeric" }) });
