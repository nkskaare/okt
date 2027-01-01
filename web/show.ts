import type { Dimensions, Exercise, Field, PerformedSet, PlannedSet, Range, Sensor, Value } from "../src/core/types.ts";
import { repeatOf, restAfter, sinceLast } from "../src/core/sets.ts";
import { isRange } from "../src/core/planned.ts";
import { formatLevels, formatTarget, type Target } from "../src/core/targets.ts";
import { dimensionOf, formatAmount } from "../src/core/units.ts";

export const words = (id: string) => id.split("/").at(-1)!.replaceAll("_", " ");
export const title = (id: string) => words(id).replace(/^./, (c) => c.toUpperCase());

/** The name of a dimension, as people say it. */
export const dimensionName = (id: string) => (id === "body_mass" ? "Body weight" : title(id));

export const SIDES = ["left", "right", "both"];
/** What a field of a set holds. Two are the same for every exercise. */
export const fieldOf = (exercise: Exercise | undefined, field: string): Field | undefined =>
  (field === "side" ? { dimension: "label", values: SIDES } : field === "rest" ? "time" : exercise?.fields[field]);

/** Fields whose value says enough without the name. */
const SELF_EXPLAINING = new Set(["load", "duration", "distance", "grade", "result"]);

const isLevelRange = (value: Value | Range<number | string>): value is Range<string> => isRange(value) && typeof (value.from ?? value.to) === "string";

function describe(field: string, value: Value | Range<number | string>, exercise: Exercise | undefined, dimensions: Dimensions): string {
  if (field === "side") return value === "both" ? "each side" : String(value);
  const spec = exercise?.fields[field];
  if (isLevelRange(value)) return formatLevels(value);
  if (typeof value === "object" && "level" in value) return value.level;
  if (typeof value === "string" || !spec) return String(value);
  const { text, unit } = formatTarget(value as Target, dimensionOf(spec), typeof spec === "object" ? spec.show_as : undefined, dimensions);
  if (dimensionOf(spec) === "count") return `${text} ${words(field)}`;
  const amount = unit ? `${text} ${unit === "per_min" ? "/min" : unit}` : text;
  return SELF_EXPLAINING.has(field) ? amount : `${words(field)} ${amount}`;
}

/** A value without its unit, for tables that have it in the heading. */
export function showValue(value: Value, spec: Field | undefined, dimensions: Dimensions): string {
  if (typeof value === "object") return value.level;
  return typeof value === "string" || !spec ? String(value) : formatAmount(value, dimensionOf(spec), typeof spec === "object" ? spec.show_as : undefined, dimensions).text;
}
export function unitName(spec: Field | undefined, dimensions: Dimensions): string {
  if (!spec) return "";
  const showAs = typeof spec === "object" ? spec.show_as : undefined;
  if (dimensionOf(spec) === "time" && !showAs) return "min:s";
  const unit = showAs ?? Object.keys(dimensions[dimensionOf(spec)]?.units ?? {})[0] ?? "";
  return unit === "per_min" ? "/min" : unit;
}

/** Sets as short text, with equal neighbours counted: "2 × 10 reps · 35 kg". */
export function showSets(sets: (PerformedSet | PlannedSet)[], exercise: Exercise | undefined, dimensions: Dimensions): string[] {
  const lines: { text: string; times: number }[] = [];
  for (const set of sets) {
    const text = Object.entries(repeatOf(set as PerformedSet)).map(([f, v]) => describe(f, v, exercise, dimensions)).join(" · ");
    const last = lines.at(-1);
    if (last?.text === text) last.times++;
    else lines.push({ text, times: 1 });
  }
  return lines.map(({ text, times }) => (text ? (times > 1 ? `${times} × ${text}` : text) : times > 1 ? `${times} sets` : ""));
}

/**
 * "rest 1:30", or "rest 1:30–2:00" if it varied. Where only the times the sets
 * were finished are known, "sets 2:30 apart". Empty if neither is.
 */
export function showRest(sets: (PerformedSet | PlannedSet)[], dimensions: Dimensions): string {
  const planned = sets.map((s) => s.rest).find(isRange) as Target | undefined;
  return planned ? `rest ${formatTarget(planned, "time", undefined, dimensions).text}` : showRests(sets as PerformedSet[], dimensions);
}
function showRests(sets: PerformedSet[], dimensions: Dimensions): string {
  const range = (seconds: number[]) => [...new Set([Math.min(...seconds), Math.max(...seconds)].map((s) => formatAmount(s, "time", undefined, dimensions).text))].join("–");
  const rests = sets.flatMap((_, i) => restAfter(sets, i) ?? []);
  const apart = sets.flatMap((_, i) => (i > 0 && restAfter(sets, i - 1) === undefined ? sinceLast(sets, i) ?? [] : []));
  return [rests.length && `rest ${range(rests)}`, apart.length && `sets ${range(apart)} apart`].filter(Boolean).join(" · ");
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
