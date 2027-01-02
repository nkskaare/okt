import type { Definitions } from "./definitions.ts";
import { flatEntries } from "./sets.ts";
import { daysBetween } from "./time.ts";
import type { ExerciseEntry, PerformedSet, StoredSession } from "./types.ts";
import { dimensionOf } from "./units.ts";

// How much each body part has worked, in hard sets, and how that compares with
// what is usual. A hard set is one taken to failure, for a body part the exercise
// mainly trains. The numbers below are estimates and opinions, so they are kept
// here and not in the packs.

/** What a set counts for the body parts an exercise also trains, next to 1 for the main ones. */
const ALSO_TRAINED = 0.5;
/** Repetitions left in the tank that halve what a set counts. */
const HALVED_BY = 5;
/** Repetitions assumed left when it cannot be worked out. */
const ASSUMED_LEFT = 2;
/** A longer hold is not a set of strength, but something like a football match. Seconds. */
const LONGEST_HOLD = 300;
/** How long a best lift says something about today, and how far back "usual" goes. */
const WEEKS = 12;
/** Fewer weeks than this say nothing about what is usual. */
export const WEEKS_NEEDED = 4;

/** For exercises that mainly train a body part, and for those that also do. */
export interface Trained {
  primary: number;
  secondary: number;
}
export interface Work {
  /** What each exercise gave each body part. */
  parts: { part: string; exercise: string; hard: Trained }[];
  /** Each exercise on its own, whatever it trains. */
  exercises: Map<string, number>;
  sets: number;
  /** Sets with an assumed number of repetitions left. */
  assumed: number;
}
export interface Usual {
  /** Whole weeks before the last 7 days that there are logs for, at most 12. */
  weeks: number;
  /** Hard sets. Empty if there are too few weeks. */
  parts: {
    part: string; recent: number; usual: number; low: number; high: number; is: "more" | "less" | "usual";
    /** Also those not done lately. `before` is the mean per week, since those add up and medians do not. */
    exercises: { exercise: string; recent: number; before: number }[];
  }[];
}

/** Epley's formula. Above 12 repetitions it says little, so those sets are left out. */
export function oneRepMax(load: number, reps: number): number | null {
  if (load <= 0 || reps < 1 || reps > 12) return null;
  return reps === 1 ? load : load * (1 + reps / 30);
}

/** What a set counts: 1 to failure, and half as much for every 5 repetitions left. */
export const hardness = (left: number): number => 0.5 ** (Math.max(0, left) / HALVED_BY);
/** Epley's formula the other way: how many repetitions were possible, without those done. */
const repsLeft = (load: number, reps: number, max: number) => 30 * (max / load - 1) - reps;

/** Endurance is not counted in sets, since its load depends on heart rate and time. */
function isStrength(fields: Record<string, Parameters<typeof dimensionOf>[0]>, set: PerformedSet): boolean {
  const dimensions = new Set(Object.values(fields).map(dimensionOf));
  if ("reps" in fields || dimensions.has("mass")) return true;
  if (["distance", "speed", "frequency"].some((d) => dimensions.has(d))) return false;
  // Climbs, and holds such as an iron cross.
  return dimensions.has("level") || (typeof set.duration === "number" && set.duration <= LONGEST_HOLD);
}

/**
 * The work in each session, by its id. Sessions are oldest first. Each set is
 * judged by the best lift of that exercise up to and including its own session,
 * so a later record does not change what earlier sets counted.
 */
export function workIn(sessions: StoredSession[], definitionsOf: (logId: string) => Definitions, loadsOf: (stored: StoredSession) => (exercise: string, set: PerformedSet) => number | null): Map<string, Work> {
  const bests = new Map<string, { date: string; max: number }[]>();
  return new Map(sessions.map((stored) => {
    const date = stored.session.start.slice(0, 10);
    const definitions = definitionsOf(stored.logId);
    const loadOf = loadsOf(stored);
    const work: Work = { parts: [], exercises: new Map(), sets: 0, assumed: 0 };
    for (const [id, entries] of Map.groupBy(workingEntries(stored), (e) => e.exercise)) {
      const exercise = definitions.exercise(id);
      const sets = entries.flatMap((e) => e.sets).filter((s) => isStrength(exercise?.fields ?? {}, s))
        .map((set) => ({ side: set.side, load: loadOf(id, set), reps: typeof set.reps === "number" ? set.reps : null }));
      const maxes = sets.flatMap(({ load, reps }) => oneRepMax(load ?? 0, reps ?? 0) ?? []);
      const recent = (bests.get(id) ?? []).filter((b) => daysBetween(b.date, date) <= 7 * WEEKS);
      if (maxes.length) recent.push({ date, max: Math.max(...maxes) });
      bests.set(id, recent);
      const max = Math.max(0, ...recent.map((b) => b.max));

      let hard = 0;
      for (const { side, load, reps } of sets) {
        const known = load !== null && load > 0 && !!reps && max > 0;
        work.sets++;
        if (!known) work.assumed++;
        // One arm or leg is half of a body part.
        hard += hardness(known ? repsLeft(load, reps, max) : ASSUMED_LEFT) * (side === "left" || side === "right" ? 0.5 : 1);
      }
      if (!hard) continue;
      work.exercises.set(id, hard);
      const { primary = [], secondary = [] } = exercise?.trains ?? {};
      for (const part of primary) work.parts.push({ part, exercise: id, hard: { primary: hard, secondary: 0 } });
      for (const part of secondary) work.parts.push({ part, exercise: id, hard: { primary: 0, secondary: hard * ALSO_TRAINED } });
    }
    return [stored.id, work];
  }));
}
/** Without warm-ups. */
export const workingEntries = ({ session }: StoredSession): ExerciseEntry[] => flatEntries(session.entries).filter((e) => !e.tags?.includes("warmup"));

const total = (values: number[]) => values.reduce((a, b) => a + b, 0);
/** Between the two nearest values. They are sorted, and there is at least one. */
function quantile(sorted: number[], share: number): number {
  const at = (sorted.length - 1) * share;
  const below = sorted[Math.floor(at)]!;
  return below + (sorted[Math.ceil(at)]! - below) * (at % 1);
}

/** The 7 days up to and including `to`, against the median of the weeks before. Days are oldest first. */
export function againstUsual(days: { date: string; work: Work }[], to: string): Usual {
  const weeks = days.length ? Math.max(0, Math.min(WEEKS, Math.floor((daysBetween(days[0]!.date, to) + 1) / 7) - 1)) : 0;
  if (weeks < WEEKS_NEEDED) return { weeks, parts: [] };
  // By body part and exercise, a sum for each week with the latest first.
  const byPart = new Map<string, Map<string, number[]>>();
  for (const { date, work } of days) {
    const week = Math.floor(daysBetween(date, to) / 7);
    if (week > weeks) continue;
    for (const { part, exercise, hard } of work.parts) {
      if (!byPart.has(part)) byPart.set(part, new Map());
      const exercises = byPart.get(part)!;
      if (!exercises.has(exercise)) exercises.set(exercise, Array<number>(weeks + 1).fill(0));
      exercises.get(exercise)![week]! += hard.primary + hard.secondary;
    }
  }
  return {
    weeks,
    parts: [...byPart].map(([part, exercises]) => {
      const [recent = 0, ...before] = Array.from({ length: weeks + 1 }, (_, week) => total([...exercises.values()].map((e) => e[week]!)));
      const sorted = before.sort((a, b) => a - b);
      const usual = quantile(sorted, 0.5);
      // Most weeks are within this. Very even training still gets some room: a fifth, and at least one set.
      const room = Math.max(1, usual * 0.2);
      const low = Math.max(0, Math.min(quantile(sorted, 0.1), usual - room));
      const high = Math.max(quantile(sorted, 0.9), usual + room);
      return { part, recent, usual, low, high, is: recent > high ? "more" as const : recent < low ? "less" as const : "usual" as const,
        exercises: [...exercises].map(([exercise, [now = 0, ...earlier]]) => ({ exercise, recent: now, before: total(earlier) / weeks }))
          .sort((a, b) => b.recent - a.recent || b.before - a.before || (a.exercise < b.exercise ? -1 : 1)),
      };
    }).sort((a, b) => b.recent - b.usual - (a.recent - a.usual) || (a.part < b.part ? -1 : 1)),
  };
}
