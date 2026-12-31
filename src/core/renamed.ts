import type { Definitions } from "./definitions.ts";
import type { Entry, PerformedSet, PlanSession, Session } from "./types.ts";

/** Fields the spec has given another name while it is a prerelease, from old to new. */
const RENAMED: Record<string, string> = { elevation_gain: "ascent" };

/** A session, logged or planned, with the names its exercises have now. What is stored changes only when it is next saved. */
export function withNewNames<T extends Session | PlanSession>(session: T, definitions: Definitions): T {
  const update = (entries: Entry[]): Entry[] => entries.map((entry) => {
    if ("group" in entry) return { ...entry, group: update(entry.group) as typeof entry.group };
    const fields = definitions.exercise(entry.exercise)?.fields;
    if (!fields) return entry;
    const name = (field: string) => {
      const now = RENAMED[field];
      return now && !(field in fields) && now in fields ? now : field;
    };
    return { ...entry, sets: entry.sets.map((set) => Object.fromEntries(Object.entries(set).map(([f, v]) => [name(f), v])) as PerformedSet) };
  });
  return session.entries ? { ...session, entries: update(session.entries as Entry[]) } : session;
}
