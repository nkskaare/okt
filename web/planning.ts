import { asDone, progress } from "../src/core/planned.ts";
import { agenda, editions, nextInTurn, type Brief, type Item, type Logged } from "../src/core/plans.ts";
import { formatTarget } from "../src/core/targets.ts";
import { dateIn } from "../src/core/time.ts";
import type { Dimensions, Plan, PlanSession, StoredPlan } from "../src/core/types.ts";
import { timeZone } from "./api.ts";
import type { LiveSession, Location } from "./live.ts";
import type { Open } from "./Review.tsx";
import { title, words } from "./show.ts";
import { sportId, sportName } from "./sports.ts";

// What the pages share about plans.

export const today = () => dateIn(new Date(), timeZone);

export interface Planned {
  plan: Plan;
  session: PlanSession;
  /** Without one it is done in turn. */
  date?: string;
  done?: Logged;
}
/** What is planned for a date, and what is next in the plans that are done in turn. */
export function plannedFor(plans: StoredPlan[], logged: Logged[], date: string): Planned[] {
  const dated: Item[] = agenda(plans.map((p) => editions(p, timeZone)), logged, date, date);
  return [...dated, ...plans.flatMap(({ plan }) => {
    const session = nextInTurn(plan, logged, date);
    return session ? [{ plan, session }] : [];
  })];
}

/** "Running · 60:00–90:00 · easy", as far as the plan says. */
export function planFacts({ id, sport, place, duration, effort }: PlanSession, dimensions: Dimensions): string {
  return [
    sport && sportName(sportId(sport)).toLowerCase() !== words(id).toLowerCase() && sportName(sportId(sport)), place,
    duration !== undefined && formatTarget(duration, "time", undefined, dimensions).text,
    effort !== undefined && dimensions.effort?.steps?.[effort - 1],
  ].filter(Boolean).join(" · ");
}
export const exercisesIn = (session: PlanSession) => {
  const names = [...new Set(progress(session, { id: "", start: "" }).map((p) => title(p.entry.exercise)))];
  return names.length > 4 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ");
};

/** Start recording it now. The location is the one used last for the sport. */
export function startPlanned(recording: LiveSession, { plan, session }: Planned) {
  const sport = sportId(session.sport ?? "");
  let location: Location = "off";
  try {
    location = (JSON.parse(localStorage.getItem("locations") ?? "{}") as Record<string, Location>)[sport] ?? "off";
  } catch {
    // Not chosen yet.
  }
  recording.start(sport, location, { plan: plan.plan, session });
}

/** A draft of it done as planned, with a question for each number the plan leaves open. */
export function donePlanned({ plan, session }: Planned, date: string): Open {
  const { session: done, open } = asDone(plan.plan, session, date);
  return {
    session: { ...done, ...(done.sport && { sport: sportId(done.sport) }) }, aliases: [], problems: [], unsaid: [], said: [],
    questions: open.map(({ exercise, field }) => `${title(exercise)}: the plan gives a range for ${words(field)}. What was it?`),
  };
}

export const day = (date: string, options: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { ...options, timeZone: "UTC" });

/** The session of the plan it was, or else its sport. */
export const briefName = ({ planned, sport }: Brief) => (planned ? title(planned.slice(planned.indexOf("/") + 1)) : sport ? sportName(sport) : "Session");
