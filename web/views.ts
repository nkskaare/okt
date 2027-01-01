import type { Panel, View } from "../src/core/views.ts";
import { sportName } from "./sports.ts";

/** Not randomUUID alone, which browsers only have over HTTPS. */
export const newId = (): string => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

export const PANELS: Record<Panel["kind"], string> = {
  totals: "Totals", over_time: "Per week or month", body: "Body", usual: "Compared with usual", exercise: "One exercise", pace: "Pace against heart rate", readings: "Readings",
};
const panels = (...kinds: Panel["kind"][]): Panel[] => kinds.map((kind) => ({ id: kind, kind }));

/** One sport, or all of them without any. */
export const viewOf = (sport?: string): View => ({
  id: sport ? `sport ${sport}` : "total", name: sport ? sportName(sport).slice(0, 40) : "Total", sports: sport ? [sport] : [], period: "13w",
  panels: sport ? panels("totals", "over_time", "exercise", "pace", "usual", "body") : panels("totals", "over_time", "usual", "body", "exercise", "pace", "readings"),
});

/** Sports of earlier sessions, the most done first. */
export function sportsBy(logged: string[]): string[] {
  const count = Map.groupBy(logged, (s) => s);
  return [...count.keys()].sort((a, b) => count.get(b)!.length - count.get(a)!.length);
}
/** Until something is chosen: everything, and the sports done most. */
export function defaultViews(logged: string[]): View[] {
  const sports = sportsBy(logged);
  return [viewOf(), ...(sports.length > 1 ? sports.slice(0, 4).map(viewOf) : [])];
}
