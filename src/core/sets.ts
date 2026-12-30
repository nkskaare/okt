import type { Entry, ExerciseEntry, PerformedSet, Session } from "./types.ts";

export const flatEntries = (entries: Entry[] = []): ExerciseEntry[] => entries.flatMap((e) => ("group" in e ? flatEntries(e.group) : [e]));

/** The set as it would be done again. When it ended and the rest after it belong to that one time. */
export const repeatOf = ({ end, rest, ...set }: PerformedSet): PerformedSet => set;
/** Whether anything is known about how the set went. */
export const isBlank = (set: PerformedSet | undefined) => !set || !Object.keys(repeatOf(set)).length;

const mapSets = (entries: Entry[], change: (set: PerformedSet) => PerformedSet): Entry[] =>
  entries.map((e) => ("group" in e ? { group: mapSets(e.group, change) } : { ...e, sets: e.sets.map(change) }));
const withSets = (session: Session, change: (set: PerformedSet) => PerformedSet): Session =>
  (session.entries ? { ...session, entries: mapSets(session.entries, change) } : session);

/** The AI does not get to see, repeat or change when sets ended. */
export const withoutEnds = (session: Session): Session => withSets(session, ({ end, ...set }) => set);

/** Which earlier set each set is, after the session was changed. New ones are not in it. */
function matchSets(before: Session, after: Session): Map<PerformedSet, PerformedSet> {
  const found = new Map<PerformedSet, PerformedSet>();
  const [old, now] = [flatEntries(before.entries), flatEntries(after.entries)];
  const seen = new Map<string, number>();
  now.forEach((entry, i) => {
    const nth = seen.get(entry.exercise) ?? 0;
    seen.set(entry.exercise, nth + 1);
    // With as many entries as before, one with another exercise was corrected.
    const earlier = old.length === now.length ? old[i] : old.filter((e) => e.exercise === entry.exercise)[nth];
    if (!earlier) return;
    if (entry.sets.length >= earlier.sets.length) return earlier.sets.forEach((set, j) => found.set(entry.sets[j]!, set));
    // Some were removed, so only those that are still the same can be told apart.
    let from = 0;
    for (const set of entry.sets) {
      const at = earlier.sets.findIndex((e, j) => j >= from && same(repeatOf(e), repeatOf(set)));
      if (at < 0) continue;
      found.set(set, earlier.sets[at]!);
      from = at + 1;
    }
  });
  return found;
}
const same = (a: PerformedSet, b: PerformedSet) => {
  const text = (set: PerformedSet) => JSON.stringify(Object.entries(set).sort(([x], [y]) => (x < y ? -1 : 1)));
  return text(a) === text(b);
};

/** Give sets back the end they had before the AI changed the session. */
export function keepEnds(before: Session, after: Session): Session {
  const matches = matchSets(before, after);
  return withSets(after, (set) => {
    const end = matches.get(set)?.end;
    return end === undefined ? set : { ...set, end };
  });
}

/**
 * Note when a set ended, if a message added exactly one. With several at once,
 * nobody said when each of them was, so they get none.
 */
export function stampEnd(before: Session, after: Session, end: string): Session {
  const matches = matchSets(before, after);
  const added = flatEntries(after.entries).flatMap((e) => e.sets).filter((s) => !matches.has(s));
  const count = (s: Session) => flatEntries(s.entries).reduce((n, e) => n + e.sets.length, 0);
  if (added.length !== 1 || count(after) !== count(before) + 1) return after;
  return withSets(after, (set) => (set === added[0] ? { ...set, end } : set));
}

/** A tag as it is stored, so the same one is always written the same way. */
export function asTag(text: string): string {
  const tag = text.trim().replace(/^#/, "").replace(/\s+/g, " ").toLowerCase();
  return /^warm[ _-]?up$/.test(tag) ? "warmup" : tag;
}

/** When the last of these sets was finished, in milliseconds. Null if none of them says. */
export function lastEnd(sets: PerformedSet[]): number | null {
  const ends = sets.flatMap((s) => (typeof s.end === "string" ? Date.parse(s.end) : []));
  return ends.length ? Math.max(...ends) : null;
}

/** Sets logged closer than this were not done one after the other. */
const CATCHING_UP = 15_000;
/**
 * The last set once more, finished just now. Several in quick succession is
 * someone catching up, and nobody knows when those were finished.
 */
export function addAgain(sets: PerformedSet[], now: string): PerformedSet[] {
  const before = lastEnd(sets);
  const justNow = before === null || Date.parse(now) - before >= CATCHING_UP;
  return [...sets, { ...repeatOf(sets.at(-1)!), ...(justNow && { end: now }) }];
}

/** Seconds of rest after a set: as logged, or else worked out from when the next one started. */
export function restAfter(sets: PerformedSet[], index: number): number | undefined {
  const [set, next] = [sets[index]!, sets[index + 1]];
  if (typeof set.rest === "number") return set.rest;
  const apart = sinceLast(sets, index + 1);
  if (apart === undefined || typeof next?.duration !== "number") return undefined;
  const rest = apart - next.duration;
  return rest >= 0 ? rest : undefined;
}

/** Seconds from when the set before was finished to when this one was. That is the rest and the set itself. */
export function sinceLast(sets: PerformedSet[], index: number): number | undefined {
  const [before, end] = [sets[index - 1]?.end, sets[index]?.end];
  if (typeof before !== "string" || typeof end !== "string") return undefined;
  const seconds = (Date.parse(end) - Date.parse(before)) / 1000;
  return seconds >= 0 ? seconds : undefined;
}
