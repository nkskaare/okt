import type { Recording } from "../core/types.ts";

/**
 * What is read from each sample. Cadence is left out: in the spec it would be a
 * bare frequency, which does not say of what. The stored file still has it.
 */
export type Sample = { at: Date } & Partial<Record<"heart_rate" | "power" | "speed" | "elevation", number>>;

const DIMENSIONS = ["heart_rate", "power", "speed", "elevation"] as const;

/** Samples as columns, without the ones that are never there. */
export function columns(samples: Sample[]): Pick<Recording, "start" | "end" | "times" | "series"> | null {
  const ordered = samples.filter((s) => Number.isFinite(s.at.getTime())).sort((a, b) => a.at.getTime() - b.at.getTime());
  if (!ordered.length) return null;
  const start = ordered[0]!.at;
  const series: Recording["series"] = {};
  for (const d of DIMENSIONS) {
    // Watches write a pulse of 0 when they lose contact.
    const values = ordered.map((s) => (Number.isFinite(s[d]) && !(d === "heart_rate" && s[d] === 0) ? s[d]! : null));
    if (values.some((v) => v !== null)) series[d] = values;
  }
  return { start, end: ordered.at(-1)!.at, times: ordered.map((s) => (s.at.getTime() - start.getTime()) / 1000), series };
}

/** Sports whose name is another one in the spec's packs. */
const SPORTS: Record<string, string> = {
  biking: "cycling", cross_country_skiing: "x_country_skiing", rock_climbing: "climbing", soccer: "football", strength_training: "strength",
};
export function sportOf(name: unknown): string | undefined {
  const sport = String(name ?? "").toLowerCase().trim().replace(/[\s-]+/g, "_");
  return !sport || ["generic", "other", "training", "all"].includes(sport) || !/^[a-z]/.test(sport) ? undefined : SPORTS[sport] ?? sport;
}

/** Drops what is unknown. */
export const known = <T extends object>(value: T) =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined && v !== null && !Number.isNaN(v))) as { [K in keyof T]?: Exclude<T[K], null | undefined> };
