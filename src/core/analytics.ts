import type { Definitions } from "./definitions.ts";
import { againstUsual, oneRepMax, workIn, workingEntries, type Trained, type Usual } from "./hard-sets.ts";
import { shareOf } from "./load.ts";
import type { Specification } from "./ports.ts";
import { flatEntries } from "./sets.ts";
import type { Dimensions, ExerciseEntry, PerformedSet, Recording, StoredMeasurement, StoredSession } from "./types.ts";
import { addDays, daysBetween, mondayOf } from "./time.ts";
import { dimensionOf } from "./units.ts";
import type { Focus, Slice } from "./views.ts";

// Facts and simple sums, and the estimates in hard-sets.ts. Every number can be
// traced to logged sets, and nothing here is stored. Which values may be added together is the vocabulary's to say.

/** The sums that make sense for any sport. Metres, seconds and kilos. */
export interface Sums {
  sessions: number;
  time: number;
  distance: number;
  load: number;
  /** Hard sets. With a body part in focus, what they gave that part. */
  hard: number;
}
export type Sum = keyof Sums;

export interface Metric {
  id: string;
  /** A field, or something worked out from several. */
  kind: "one_rep_max" | "load_lifted" | "pace" | "best" | "total" | "level";
  field: string;
  dimension: string;
  showAs?: string;
  /** For levels: the scale, easiest first. A value is an index into it. */
  levels?: string[];
  /** Only sets with this label, such as the result "send". */
  only?: string;
  /** One per session, oldest first. */
  points: { date: string; session: string; value: number }[];
}
export interface PartSums {
  sets: Trained;
  load: Trained;
  hard: Trained;
}
/**
 * With a focus, the sums, exercises and paces are of what trains that body part.
 * The body parts are always all of them, so that another one can be chosen.
 */
export interface Analytics {
  from: string;
  to: string;
  bucket: "week" | "month";
  /** First day of each week or month. */
  buckets: string[];
  totals: Sums;
  /** Sets of bodyweight exercises that are not in the load, since no body weight is known. */
  unknownLoads: number;
  /** The same number of days before. Null when everything is shown. */
  before: Sums | null;
  sports: { sport: string; total: Sums; perBucket: Sums[] }[];
  exercises: { exercise: string; sessions: number; metrics: Metric[] }[];
  /** Seconds per kilometre against average heart rate, for sessions with both. */
  paces: { sport: string; points: { date: string; session: string; pace: number; heartRate: number }[] }[];
  /** Sets and kilos lifted without warm-ups, by body part. */
  bodyParts: ({ part: string; exercises: ({ exercise: string } & PartSums)[] } & PartSums)[];
  /** All sets behind the hard sets, and those where the repetitions left were assumed. */
  hardSets: { sets: number; assumed: number };
  /** Hard sets in the last 7 days, whatever the period is. */
  usual: Usual;
  /** `mean` is of the 7 days up to each reading. */
  readings: { dimension: string; points: { at: string; value: number; mean: number }[] }[];
}

const DAY = 86_400_000;
const WEEKS = { "4w": 4, "13w": 13, "1y": 52 };

const none = (): Sums => ({ sessions: 0, time: 0, distance: 0, load: 0, hard: 0 });
const add = (to: Sums, sums: Sums) => {
  for (const key of Object.keys(to) as Sum[]) to[key] += sums[key];
};
const noneOfPart = (): PartSums => ({ sets: { primary: 0, secondary: 0 }, load: { primary: 0, secondary: 0 }, hard: { primary: 0, secondary: 0 } });
const amount = (set: PerformedSet, field: string) => (typeof set[field] === "number" ? set[field] as number : undefined);
/** With "both", the numbers are per side. */
const sides = (set: PerformedSet) => (set.side === "both" ? 2 : 1);

/** Kilograms in one set of an exercise. Null if it is not known. */
type LoadOf = (exercise: string, set: PerformedSet) => number | null;

/** The session with only some of its exercises. Null if none are left. */
function only(stored: StoredSession, wanted: (exercise: string) => boolean): StoredSession | null {
  const all = flatEntries(stored.session.entries);
  const entries = all.filter((e) => wanted(e.exercise));
  if (!entries.length) return null;
  if (entries.length === all.length) return stored;
  // How long the rest took is not known, so neither is the time of these.
  const { duration: _, ...session } = stored.session;
  return { ...stored, session: { ...session, entries } };
}

function sumsOf({ session }: StoredSession, definitions: Definitions, loadOf: LoadOf): Sums {
  const sums = { ...none(), sessions: 1 };
  let setTime = 0;
  for (const { exercise, sets } of flatEntries(session.entries)) {
    const fields = definitions.exercise(exercise)?.fields ?? {};
    for (const set of sets) {
      for (const [field, spec] of Object.entries(fields)) {
        const value = amount(set, field);
        if (value === undefined) continue;
        if (dimensionOf(spec) === "distance") sums.distance += value * sides(set);
        if (dimensionOf(spec) === "time") setTime += value * sides(set);
      }
      sums.load += liftedIn(set, loadOf(exercise, set));
    }
  }
  sums.time = session.duration ?? setTime;
  return sums;
}
/** More help than body weight lifts nothing. */
const liftedIn = (set: PerformedSet, load: number | null) => Math.max(0, load ?? 0) * (amount(set, "reps") ?? 0) * sides(set);

/** What can be followed over time for one exercise in one session. */
function metricsOf(entries: ExerciseEntry[], definitions: Definitions, dimensions: Dimensions, loadOf: LoadOf): (Omit<Metric, "points"> & { value: number })[] {
  const { exercise } = entries[0]!;
  const { fields = {} } = definitions.exercise(exercise) ?? {};
  const sets = entries.flatMap((e) => e.sets);
  const found: (Omit<Metric, "points"> & { value: number })[] = [];
  const best = (values: (number | null | undefined)[]) => {
    const known = values.filter((v) => v !== null && v !== undefined);
    return known.length ? Math.max(...known) : undefined;
  };
  const push = (metric: Omit<Metric, "points" | "id">, value: number | undefined) => {
    if (value !== undefined) found.push({ id: [metric.kind, metric.field, metric.only].filter(Boolean).join(" "), ...metric, value });
  };

  if (("load" in fields || shareOf(exercise)) && "reps" in fields) {
    push({ kind: "one_rep_max", field: "load", dimension: "mass" }, best(sets.map((s) => oneRepMax(loadOf(exercise, s) ?? 0, amount(s, "reps") ?? 0))));
    push({ kind: "load_lifted", field: "load", dimension: "mass" }, sets.reduce((n, s) => n + liftedIn(s, loadOf(exercise, s)), 0) || undefined);
  }
  if ("distance" in fields && "duration" in fields) {
    const timed = sets.filter((s) => amount(s, "distance") && amount(s, "duration"));
    const total = (field: string) => timed.reduce((n, s) => n + amount(s, field)!, 0);
    push({ kind: "pace", field: "duration", dimension: "time" }, timed.length ? total("duration") / total("distance") * 1000 : undefined);
  }
  const labels = Object.entries(fields).filter(([, spec]) => dimensionOf(spec) === "label").map(([field]) => field);
  for (const [field, spec] of Object.entries(fields)) {
    const dimension = dimensionOf(spec);
    if (dimension === "label") continue;
    if (dimension === "level") {
      const scale = typeof spec === "object" ? spec.scale! : "";
      const levels = definitions.scale(scale)?.levels ?? [];
      // Levels on other scales, such as a gym's colours, cannot be compared with these.
      const hardest = (of: PerformedSet[]) => best(of.map((s) => (typeof s[field] === "string" ? levels.indexOf(s[field] as string) : -1)).filter((i) => i >= 0));
      push({ kind: "level", field, dimension, levels }, hardest(sets));
      for (const label of labels) {
        for (const only of new Set(sets.map((s) => s[label]))) {
          if (typeof only === "string") push({ kind: "level", field, dimension, levels, only }, hardest(sets.filter((s) => s[label] === only)));
        }
      }
      continue;
    }
    const showAs = typeof spec === "object" && spec.show_as ? { showAs: spec.show_as } : {};
    const values = sets.map((s) => amount(s, field));
    push({ kind: "best", field, dimension, ...showAs }, best(values));
    if (dimensions[dimension]?.adds_up && values.some((v) => v !== undefined)) {
      push({ kind: "total", field, dimension, ...showAs }, sets.reduce((n, s) => n + (amount(s, field) ?? 0) * sides(s), 0));
    }
  }
  return found;
}

function weekMean(measurements: StoredMeasurement[], dimension: string, at: string): number {
  const until = Date.parse(at);
  const values = measurements.flatMap(({ measurement: m }) => (m.dimension === dimension && Date.parse(m.at) <= until && Date.parse(m.at) > until - 7 * DAY ? m.value : []));
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function paceAndPulse({ session }: StoredSession): { pace: number; heartRate: number } | null {
  const heartRate = session.sensors?.find((s) => s.dimension === "heart_rate" && s.average !== undefined)?.average;
  let distance = 0;
  let time = 0;
  for (const set of flatEntries(session.entries).flatMap((e) => e.sets)) {
    if (!amount(set, "distance") || !amount(set, "duration")) continue;
    distance += amount(set, "distance")!;
    time += amount(set, "duration")!;
  }
  return heartRate && distance ? { pace: time / distance * 1000, heartRate } : null;
}

/** The latest reading at or before the start, or on or before the day if there is no time. Readings are oldest first. */
function bodyMassAt(start: string, readings: StoredMeasurement[]): number | null {
  const before = (at: string) => (start.length > 10 ? Date.parse(at) <= Date.parse(start) : at.slice(0, 10) <= start);
  return readings.findLast(({ measurement: m }) => m.dimension === "body_mass" && before(m.at))?.measurement.value ?? null;
}

export function analyse({ sessions, measurements, definitionsOf, loadOf, dimensions, slice, today, focus }: {
  sessions: StoredSession[]; measurements: StoredMeasurement[]; definitionsOf(logId: string): Definitions; loadOf: Specification["loadOf"]; dimensions: Dimensions; slice: Slice; today: string; focus?: Focus | undefined;
}): Analytics {
  const { period } = slice;
  const to = typeof period === "object" && period.to && period.to < today ? period.to : today;
  const dayOf = (s: StoredSession) => s.session.start.slice(0, 10);
  const until = sessions.filter((s) => dayOf(s) <= to).sort((a, b) => (a.session.start < b.session.start ? -1 : 1));
  const dated = until.filter((s) => !slice.sports.length || slice.sports.includes(s.session.sport ?? ""));
  const taken = measurements.filter((m) => m.measurement.at.slice(0, 10) <= to).sort((a, b) => Date.parse(a.measurement.at) - Date.parse(b.measurement.at));
  // Readings have no sport, so they do not stretch the time shown for one.
  const firstReading = slice.sports.length && dated.length ? undefined : taken[0]?.measurement.at.slice(0, 10);
  const first = [dated[0] && dayOf(dated[0]), firstReading, to].filter((d) => d !== undefined).sort()[0]!;
  const from = typeof period === "object" ? period.from : mondayOf(period === "all" ? first : addDays(to, -7 * (WEEKS[period] - 1)));

  const bucket = slice.bucket ?? (daysBetween(from, to) > 7 * 60 ? "month" : "week");
  const bucketOf = (date: string) => (bucket === "week" ? mondayOf(date) : `${date.slice(0, 7)}-01`);
  const buckets: string[] = [];
  for (let at = bucketOf(from); at <= to; at = bucket === "week" ? addDays(at, 7) : bucketOf(addDays(at, 32))) buckets.push(at);

  const loadsOf = (stored: StoredSession): LoadOf => {
    const definitions = definitionsOf(stored.logId);
    const bodyMass = bodyMassAt(stored.session.start, taken);
    return (id, set) => {
      const exercise = definitions.exercise(id);
      return exercise ? loadOf(exercise, set, { bodyweight: shareOf(id), bodyMass }) : null;
    };
  };
  // A best lift counts whatever sport it was in.
  const work = workIn(until, definitionsOf, loadsOf);
  const hardSets = { sets: 0, assumed: 0 };

  const totals = none();
  let unknownLoads = 0;
  const before = period === "all" ? null : none();
  const beforeFrom = addDays(from, -(daysBetween(from, to) + 1));
  const sports = new Map<string, { total: Sums; perBucket: Sums[] }>();
  const exercises = new Map<string, { sessions: number; metrics: Map<string, Metric> }>();
  const paces = new Map<string, Analytics["paces"][number]["points"]>();
  const parts = new Map<string, { sums: PartSums; exercises: Map<string, PartSums> }>();
  /** Both the sum of a body part and what one exercise gave it. */
  const sumsFor = (part: string, exercise: string): PartSums[] => {
    if (!parts.has(part)) parts.set(part, { sums: noneOfPart(), exercises: new Map() });
    const { sums, exercises } = parts.get(part)!;
    if (!exercises.has(exercise)) exercises.set(exercise, noneOfPart());
    return [sums, exercises.get(exercise)!];
  };

  for (const stored of dated) {
    const date = dayOf(stored);
    if (date < from && (!before || date < beforeFrom)) continue;
    const definitions = definitionsOf(stored.logId);
    const bodyMass = bodyMassAt(stored.session.start, taken);
    const load = loadsOf(stored);
    const done = work.get(stored.id)!;
    const trains = (id: string) => {
      const { primary = [], secondary = [] } = definitions.exercise(id)?.trains ?? {};
      return !focus || [...primary, ...secondary].some((part) => part === focus.part);
    };
    const chosen = (id: string) => trains(id) && (!focus?.exercise || id === focus.exercise);
    const seen = focus ? only(stored, chosen) : stored;
    const sums = seen ? sumsOf(seen, definitions, load) : none();
    sums.hard = focus ? done.parts.filter((p) => p.part === focus.part && chosen(p.exercise)).reduce((n, { hard }) => n + hard.primary + hard.secondary, 0)
      : [...done.exercises.values()].reduce((a, b) => a + b, 0);
    if (date < from) {
      add(before!, sums);
      continue;
    }
    add(totals, sums);
    if (bodyMass === null) unknownLoads += flatEntries(seen?.session.entries).reduce((n, e) => n + (shareOf(e.exercise) ? e.sets.filter((s) => amount(s, "reps")).length : 0), 0);
    const sport = stored.session.sport ?? "";
    if (seen && !sports.has(sport)) sports.set(sport, { total: none(), perBucket: buckets.map(none) });
    if (seen) {
      add(sports.get(sport)!.total, sums);
      add(sports.get(sport)!.perBucket[buckets.indexOf(bucketOf(date))]!, sums);
    }

    const pulse = seen && paceAndPulse(seen);
    if (pulse) paces.set(sport, [...(paces.get(sport) ?? []), { date, session: stored.id, ...pulse }]);

    const byExercise = Map.groupBy(workingEntries(stored), (e) => e.exercise);
    for (const [exercise, entries] of byExercise) {
      // The others that train the part are kept with one exercise in focus, to choose between.
      if (trains(exercise)) {
        if (!exercises.has(exercise)) exercises.set(exercise, { sessions: 0, metrics: new Map() });
        const known = exercises.get(exercise)!;
        known.sessions++;
        for (const { value, ...metric } of metricsOf(entries, definitions, dimensions, load)) {
          if (!known.metrics.has(metric.id)) known.metrics.set(metric.id, { ...metric, points: [] });
          const kept = known.metrics.get(metric.id)!;
          // A newer pack version may have more levels, so an index means what it did in its own version.
          const at = metric.levels && kept.levels!.join() !== metric.levels.join() ? kept.levels!.indexOf(metric.levels[value]!) : value;
          if (at >= 0 || !metric.levels) kept.points.push({ date, session: stored.id, value: at });
        }
      }
      const { primary = [], secondary = [] } = definitions.exercise(exercise)?.trains ?? {};
      const sets = entries.flatMap((e) => e.sets);
      const lifted = sets.reduce((n, s) => n + liftedIn(s, load(exercise, s)), 0);
      for (const [key, names] of [["primary", primary], ["secondary", secondary]] as const) {
        for (const part of names) {
          for (const sum of sumsFor(part, exercise)) {
            sum.sets[key] += sets.length;
            sum.load[key] += lifted;
          }
        }
      }
    }
    hardSets.sets += done.sets;
    hardSets.assumed += done.assumed;
    for (const { part, exercise, hard } of done.parts) {
      for (const sum of sumsFor(part, exercise)) {
        sum.hard.primary += hard.primary;
        sum.hard.secondary += hard.secondary;
      }
    }
  }

  const readings = Map.groupBy(taken.filter((m) => m.measurement.at.slice(0, 10) >= from), (m) => m.measurement.dimension);
  return {
    from, to, bucket, buckets, totals, unknownLoads, before, hardSets,
    usual: againstUsual(dated.map((s) => ({ date: dayOf(s), work: work.get(s.id)! })), to),
    sports: [...sports].map(([sport, s]) => ({ sport, ...s })).sort((a, b) => b.total.sessions - a.total.sessions || (a.sport < b.sport ? -1 : 1)),
    exercises: [...exercises].map(([exercise, e]) => ({ exercise, sessions: e.sessions, metrics: [...e.metrics.values()] }))
      .sort((a, b) => b.sessions - a.sessions || (a.exercise < b.exercise ? -1 : 1)),
    paces: [...paces].map(([sport, points]) => ({ sport, points })).sort((a, b) => b.points.length - a.points.length),
    bodyParts: [...parts].map(([part, { sums, exercises: by }]) => ({ part, ...sums, exercises: [...by].map(([exercise, n]) => ({ exercise, ...n })) })).sort((a, b) => b.sets.primary - a.sets.primary || b.sets.secondary - a.sets.secondary || (a.part < b.part ? -1 : 1)),
    readings: [...readings].map(([dimension, m]) => ({ dimension, points: m.map(({ measurement: { at, value } }) => ({ at, value, mean: weekMean(taken, dimension, at) })) })).sort((a, b) => b.points.length - a.points.length),
  };
}

export interface Curve {
  id: string;
  start: string;
  /** Seconds that each point is an average of. */
  step: number;
  /** Seconds since the start. */
  times: number[];
  series: Record<string, (number | null)[]>;
}
/** A recording with few enough points to draw. A pause becomes a point without values. */
export function curveOf({ id, start, times, series }: Recording, points = 600): Curve {
  const last = times.at(-1) ?? 0;
  const step = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((s) => last / s <= points) ?? Math.ceil(last / points);
  const groups = new Map<number, number[]>();
  let previous = 0;
  times.forEach((t, i) => {
    const at = Math.floor(t / step) * step;
    if (t - previous > Math.max(30, 2 * step)) groups.set(Math.floor(previous / step) * step + step, []);
    if (!groups.has(at)) groups.set(at, []);
    groups.get(at)!.push(i);
    previous = t;
  });
  return {
    id, start: start.toISOString(), step, times: [...groups.keys()],
    series: Object.fromEntries(Object.entries(series).map(([dimension, values]) => [dimension, [...groups.values()].map((group) => {
      const known = group.map((i) => values[i]).filter((v) => v !== null && v !== undefined);
      return known.length ? Number((known.reduce((a, b) => a + b, 0) / known.length).toPrecision(4)) : null;
    })])),
  };
}

/** What was recorded at an instant. Null outside the recording or during a pause. */
export function valueAt(curve: Curve, dimension: string, instant: string): number | null {
  const at = (Date.parse(instant) - Date.parse(curve.start)) / 1000;
  const i = curve.times.findLastIndex((t) => t <= at);
  return i >= 0 && at < curve.times[i]! + curve.step ? curve.series[dimension]?.[i] ?? null : null;
}
