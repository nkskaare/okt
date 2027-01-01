import type { Entry, ExerciseEntry, PerformedSet, PlanEntry, PlanExerciseEntry, PlannedSet, PlanSession, Range, Session, Value } from "./types.ts";

// From what a plan says to what was done. A target is never taken for a result: only
// exact numbers are filled in, when the person says a set was done as planned.

export const isRange = (value: Value | Range<number | string> | undefined): value is Range<number | string> => typeof value === "object" && !("level" in value);

export const flatPlanned = (entries: PlanEntry[] = [], path: number[] = []): { entry: PlanExerciseEntry; path: number[] }[] =>
  entries.flatMap((e, i) => ("group" in e ? flatPlanned(e.group, [...path, i]) : [{ entry: e, path: [...path, i] }]));
const flatDone = (entries: Entry[] = [], path: number[] = []): { entry: ExerciseEntry; path: number[] }[] =>
  entries.flatMap((e, i) => ("group" in e ? flatDone(e.group, [...path, i]) : [{ entry: e, path: [...path, i] }]));
/** A warm-up and the real thing are different, though the exercise is the same. */
const keyOf = (e: { exercise: string; tags?: string[] }) => `${e.exercise}${e.tags?.includes("warmup") ? " warmup" : ""}`;

/** Each planned exercise, in order, with how many of its sets are done. */
export function progress(planned: PlanSession, session: Session): { entry: PlanExerciseEntry; done: number }[] {
  const left = new Map<string, number>();
  for (const { entry } of flatDone(session.entries)) left.set(keyOf(entry), (left.get(keyOf(entry)) ?? 0) + entry.sets.length);
  return flatPlanned(planned.entries).map(({ entry }) => {
    const done = Math.min(left.get(keyOf(entry)) ?? 0, entry.sets.length);
    left.set(keyOf(entry), (left.get(keyOf(entry)) ?? 0) - done);
    return { entry, done };
  });
}

/** What a target says exactly, and the fields where it leaves room. The rest that was planned is not the rest that was taken. */
export function exactly({ rest, ...set }: PlannedSet): { set: PerformedSet; open: string[] } {
  const fields = Object.entries(set);
  return {
    set: Object.fromEntries(fields.filter(([, v]) => !isRange(v))) as PerformedSet,
    open: fields.filter(([, v]) => isRange(v)).map(([f]) => f),
  };
}

/** The next set of a planned exercise, done as planned. `open` are the numbers to ask for. */
export function addPlanned(session: Session, planned: PlanSession, index: number, end: string): { session: Session; path: number[]; set: number; open: string[] } {
  const { entry, path: from } = flatPlanned(planned.entries)[index]!;
  const { done } = progress(planned, session)[index]!;
  const { set, open } = exactly(entry.sets[Math.min(done, entry.sets.length - 1)]!);
  const performed: PerformedSet = { ...set, end };
  const entries = structuredClone(session.entries ?? []);
  const same = flatDone(entries).findLast((e) => keyOf(e.entry) === keyOf(entry));
  const result = (path: number[], at: number) => ({ session: { ...session, entries }, path, set: at, open });
  if (same) return result(same.path, same.entry.sets.push(performed) - 1);

  const added: ExerciseEntry = { exercise: entry.exercise, ...(entry.tags && { tags: entry.tags }), sets: [performed] };
  if (from.length === 1) return result([entries.push(added) - 1], 0);
  // In a superset, next to the others from it.
  const mates = flatPlanned(planned.entries).filter((e) => e.path[0] === from[0]).map((e) => keyOf(e.entry));
  const at = entries.findLastIndex((e) => "group" in e && flatDone(e.group).some((x) => mates.includes(keyOf(x.entry))));
  if (at < 0) return result([entries.push({ group: [added] }) - 1, 0], 0);
  return result([at, (entries[at] as { group: Entry[] }).group.push(added) - 1], 0);
}

/** The whole session, done as planned. How it felt and how long it took are not known, unless the plan gave an exact time. */
export function asDone(plan: string, planned: PlanSession, start: string): { session: Session; open: { exercise: string; field: string }[] } {
  const open: { exercise: string; field: string }[] = [];
  const fill = (entries: PlanEntry[]): Entry[] => entries.map((e) => {
    if ("group" in e) return { group: fill(e.group) } as Entry;
    return { exercise: e.exercise, ...(e.tags && { tags: e.tags }), sets: e.sets.map((s) => {
      const { set, open: fields } = exactly(s);
      for (const field of fields) if (!open.some((o) => o.exercise === e.exercise && o.field === field)) open.push({ exercise: e.exercise, field });
      return set;
    }) };
  });
  const { sport, place, duration, entries } = planned;
  return { open, session: {
    id: "draft", start, planned: `${plan}/${planned.id}`, ...(sport && { sport }), ...(place && { place }),
    ...(typeof duration === "number" && { duration }), ...(entries?.length && { entries: fill(entries) }),
  } };
}
