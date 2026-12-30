import type { Dimensions, Exercise, PerformedSet, Sensor, Value } from "../src/core/types.ts";
import { dimensionOf, formatAmount } from "../src/core/units.ts";

export const words = (id: string) => id.split("/").at(-1)!.replaceAll("_", " ");
export const title = (id: string) => words(id).replace(/^./, (c) => c.toUpperCase());

/** Fields whose value says enough without the name. */
const SELF_EXPLAINING = new Set(["load", "duration", "distance", "grade", "result"]);

function showValue(field: string, value: Value, exercise: Exercise | undefined, dimensions: Dimensions): string {
  if (field === "side") return value === "both" ? "each side" : String(value);
  const spec = exercise?.fields[field];
  if (typeof value === "object") return value.level;
  if (typeof value === "string" || !spec) return String(value);
  const { text, unit } = formatAmount(value, dimensionOf(spec), typeof spec === "object" ? spec.show_as : undefined, dimensions);
  if (dimensionOf(spec) === "count") return `${text} ${words(field)}`;
  const amount = unit ? `${text} ${unit === "per_min" ? "/min" : unit}` : text;
  return SELF_EXPLAINING.has(field) ? amount : `${words(field)} ${amount}`;
}

/** Sets as short text, with equal neighbours counted: "2 × 10 reps · 35 kg". */
export function showSets(sets: PerformedSet[], exercise: Exercise | undefined, dimensions: Dimensions): string[] {
  const lines: { text: string; times: number }[] = [];
  for (const set of sets) {
    const text = Object.entries(set).map(([f, v]) => showValue(f, v, exercise, dimensions)).join(" · ");
    const last = lines.at(-1);
    if (last?.text === text) last.times++;
    else lines.push({ text, times: 1 });
  }
  return lines.map(({ text, times }) => (text ? (times > 1 ? `${times} × ${text}` : text) : times > 1 ? `${times} sets` : ""));
}

/** "heart rate 140 bpm average, 160 bpm max". Empty for a recording without either. */
export function showSensor(sensor: Sensor, dimensions: Dimensions): string {
  const amounts = (["average", "max"] as const).flatMap((key) => {
    if (sensor[key] === undefined) return [];
    const { text, unit } = formatAmount(sensor[key], sensor.dimension, sensor.dimension === "speed" ? "km/h" : undefined, dimensions);
    return `${Number(Number(text).toFixed(1))} ${unit} ${key}`;
  });
  return amounts.length ? `${words(sensor.dimension)} ${amounts.join(", ")}` : "";
}

export function showDay(start: string): string {
  const day = new Date(`${start.slice(0, 10)}T12:00:00`);
  const sameYear = day.getFullYear() === new Date().getFullYear();
  const text = day.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", ...(!sameYear && { year: "numeric" }) });
  return start.length > 10 ? `${text}, ${start.slice(11, 16)}` : text;
}
