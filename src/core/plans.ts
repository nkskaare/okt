import type { Plan, PlanSession, PlanVersion, Session, StoredPlan, StoredSession, Weekday } from "./types.ts";
import { addDays, dateIn, daysBetween, mondayOf } from "./time.ts";

// Reading and changing a plan. Every change gives a new plan document that follows
// the spec, and the server validates it like any other.

export const WEEKDAYS: Weekday[] = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
export const weekdayIn = (date: string): Weekday => WEEKDAYS[daysBetween(mondayOf(date), date)]!;

/** None for a plan made of blocks. They are plans of their own. */
export const sessionsOf = (plan: Plan): PlanSession[] => plan.sessions ?? [];
export const dayOf = (plan: Plan, date: string) => daysBetween(plan.start!, date) + 1;
export const dateOf = (plan: Plan, day: number) => addDays(plan.start!, day - 1);
/** The last date of a plan that ends, if it is known. */
export const lastDate = (plan: Plan): string | null => (typeof plan.end === "string" ? plan.end : plan.end !== undefined && plan.start ? dateOf(plan, plan.end) : null);

export type Schedule = Pick<PlanSession, "weekdays" | "days" | "every" | "except" | "date">;
export type Exception = NonNullable<PlanSession["except"]>[number];
export function contentsOf({ weekdays, days, every, except, date, ...contents }: PlanSession): Omit<PlanSession, keyof Schedule> {
  return contents;
}
export const scheduleOf = ({ weekdays, days, every, except, date }: PlanSession): Schedule =>
  ({ ...(weekdays && { weekdays }), ...(days && { days }), ...(every !== undefined && { every }), ...(except?.length && { except }), ...(date !== undefined && { date }) });
/** Done whenever it fits, one after the other. */
export const isInTurn = (s: PlanSession) => !s.weekdays && !s.days && s.date === undefined;
export const repeats = (s: PlanSession) => s.weekdays !== undefined || s.every !== undefined;

/** An exception as a range, both ends included. */
export const rangeOf = (e: Exception) => (typeof e === "string" ? { from: e, to: e } : e);
/** Skips these dates too. What the new range covers is not listed twice. */
export function except(session: PlanSession, from: string, to: string): PlanSession {
  if (from > to) throw new Error(`${to} is before ${from}.`);
  const old = session.except ?? [];
  const within = (a: Exception, b: { from: string; to: string }) => rangeOf(a).from >= b.from && rangeOf(a).to <= b.to;
  const added: Exception = from === to ? from : { from, to };
  if (old.some((e) => within(added, rangeOf(e)))) return session;
  return { ...session, except: [...old.filter((e) => !within(e, { from, to })), added].sort((a, b) => (rangeOf(a).from < rangeOf(b).from ? -1 : 1)) };
}

/** One session on one date. */
export interface Occurrence {
  plan: Plan;
  session: PlanSession;
  date: string;
}
const byDate = (a: { date: string }, b: { date: string }) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
/** What a plan with a start says for these dates, both included. */
export function occurrences(plan: Plan, from: string, to: string): Occurrence[] {
  if (!plan.start) return [];
  const end = lastDate(plan);
  const [first, last] = [from > plan.start ? from : plan.start, end !== null && end < to ? end : to];
  const dates = ({ weekdays, days = [], every, date }: PlanSession): string[] => {
    if (date !== undefined) return [date];
    if (weekdays) return Array.from({ length: Math.max(0, daysBetween(first, last) + 1) }, (_, i) => addDays(first, i)).filter((d) => weekdays.includes(weekdayIn(d)));
    return days.flatMap((day) => {
      if (!every) return [dateOf(plan, day)];
      const found: string[] = [];
      for (let d = day + Math.max(0, Math.ceil((dayOf(plan, first) - day) / every)) * every; d <= dayOf(plan, last); d += every) found.push(dateOf(plan, d));
      return found;
    });
  };
  return sessionsOf(plan).flatMap((session) => dates(session).filter((d) => d >= first && d <= last && !session.except?.map(rangeOf).some((e) => d >= e.from && d <= e.to)).map((date) => ({ plan, session, date }))).sort(byDate);
}

/** A plan as it was from a date until the next one. */
export interface Edition {
  from: string;
  plan: Plan;
}
/**
 * What a plan said day by day: the last version saved by the end of the day. So a
 * change never alters what was planned before it. Days before the first version
 * get that one.
 */
export function editions({ versions, ...latest }: StoredPlan, timeZone: string): Edition[] {
  const byDay = new Map([...versions, latest].map((v) => [dateIn(new Date(v.at), timeZone), v.plan]));
  return [...byDay].map(([from, plan], i) => ({ from: i ? from : "", plan }));
}
const planned = (plan: Plan | Edition[], from: string, to: string): Occurrence[] =>
  !Array.isArray(plan) ? occurrences(plan, from, to) : plan.flatMap((e, i) => {
    const next = plan[i + 1];
    const last = next && next.from <= to ? addDays(next.from, -1) : to;
    return occurrences(e.plan, e.from > from ? e.from : from, last);
  });
const QUARTER = 15 * 60_000;
/**
 * Without versions that no day ended with. All time zones are whole quarters from UTC,
 * so of those saved in the same quarter only the last can be one.
 */
export function withoutDrafts(stored: StoredPlan): StoredPlan {
  const quarter = (v: PlanVersion) => Math.floor(Date.parse(v.at) / QUARTER);
  return { ...stored, versions: stored.versions.filter((v, i, all) => quarter(v) !== quarter(all[i + 1] ?? stored)) };
}

/** A logged session that says which planned one it was. */
export interface Logged {
  /** plan/session */
  planned: string;
  date: string;
  id: string;
}
/** What a calendar needs to know about a logged session. */
export interface Brief extends Pick<Session, "sport" | "planned" | "place" | "duration" | "effort"> {
  id: string;
  date: string;
}
export const briefOf = ({ id, session: { start, sport, planned, place, duration, effort } }: StoredSession): Brief => ({
  id, date: start.slice(0, 10), ...(sport && { sport }), ...(planned && { planned }), ...(place && { place }), ...(duration !== undefined && { duration }), ...(effort !== undefined && { effort }),
});
export const plannedOnes = (briefs: Brief[]): Logged[] => briefs.flatMap(({ id, date, planned }) => (planned ? [{ id, date, planned }] : []));
export interface Item extends Occurrence {
  /** What was logged for it. */
  done?: Logged;
}
/** A session done this many days early or late, or any day that week, still counts as the planned one. */
const NEAR = 3;
/** All plans together, with what was done. A session that was moved in life but not in the plan goes with the nearest one. */
export function agenda(plans: (Plan | Edition[])[], logged: Logged[], from: string, to: string): Item[] {
  const items: Item[] = plans.flatMap((p) => planned(p, addDays(from, -9), addDays(to, 9)));
  const same = (item: Item, l: Logged) => !item.done && l.planned === `${item.plan.plan}/${item.session.id}`;
  const left = logged.filter((l) => {
    const item = items.find((i) => i.date === l.date && same(i, l));
    if (item) item.done = l;
    return !item;
  });
  for (const l of left.sort((a, b) => (a.date < b.date ? -1 : 1))) {
    const near = items.filter((i) => same(i, l) && (Math.abs(daysBetween(i.date, l.date)) <= NEAR || mondayOf(i.date) === mondayOf(l.date)))
      .sort((a, b) => Math.abs(daysBetween(a.date, l.date)) - Math.abs(daysBetween(b.date, l.date)));
    if (near[0]) near[0].done = l;
  }
  return items.filter((i) => i.date >= from && i.date <= to).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** The agenda, and every logged session that is not the answer to something in it. */
export function calendar(plans: (Plan | Edition[])[], briefs: Brief[], from: string, to: string): { items: Item[]; others: Brief[] } {
  // Wider, since one that was done late may belong to a day just outside.
  const items = agenda(plans, plannedOnes(briefs), addDays(from, -9), addDays(to, 9));
  const used = new Set(items.flatMap((i) => i.done?.id ?? []));
  const within = ({ date }: { date: string }) => date >= from && date <= to;
  return { items: items.filter(within), others: briefs.filter((b) => within(b) && !used.has(b.id)).sort(byDate) };
}

/** For sessions without a fixed day: the one after the last that was done. Null if the plan is not going on. */
export function nextInTurn(plan: Plan, logged: Logged[], today: string): PlanSession | null {
  const end = lastDate(plan);
  if ((plan.start && plan.start > today) || (end !== null && end < today)) return null;
  const turns = sessionsOf(plan).filter(isInTurn);
  const last = logged.filter((l) => turns.some((s) => l.planned === `${plan.plan}/${s.id}`)).sort(byDate).at(-1);
  return turns.length ? turns[(turns.findIndex((s) => last?.planned === `${plan.plan}/${s.id}`) + 1) % turns.length]! : null;
}
/** Plans that wait to be started. A block does when the plan has begun and the block before it is over. */
export function waiting(plans: Plan[], today: string): Plan[] {
  const held = new Set(plans.flatMap(({ start, blocks = [] }) => {
    const over = (p: Plan) => p.start !== undefined && (lastDate(p) ?? today) < today;
    const now = blocks.flatMap((id) => plans.find((p) => p.plan === id) ?? []).find((p) => !over(p));
    const next = start && start <= today && now && !now.start ? now.plan : null;
    return blocks.filter((id) => id !== next);
  }));
  return plans.filter((p) => !p.start && !held.has(p.plan) && (p.blocks || sessionsOf(p).some((s) => !isInTurn(s))));
}

/** An ID the spec accepts. */
export function asId(text: string): string {
  const plain = text.toLowerCase().replace(/[øœ]/g, "o").replace(/æ/g, "ae").normalize("NFD").replace(/[^a-z0-9]+/g, (m) => (/^\p{M}+$/u.test(m) ? "" : "_")).replace(/^_+|_+$/g, "").slice(0, 50);
  return /^[a-z]/.test(plain) ? plain : plain ? `s_${plain}` : "";
}
export function freeId(wanted: string, taken: string[]): string {
  let id = wanted;
  for (let n = 2; taken.includes(id); n++) id = `${wanted}_${n}`;
  return id;
}

function find(plan: Plan, id: string): PlanSession {
  const session = sessionsOf(plan).find((s) => s.id === id);
  if (!session) throw new Error(`The plan has no session called ${id}.`);
  return session;
}
function on(plan: Plan, id: string, date: string): PlanSession {
  const session = find(plan, id);
  if (!occurrences(withSessions(plan, [session]), date, date).length) throw new Error(`${id} is not planned on ${date}.`);
  return session;
}
function inside(plan: Plan, date: string) {
  const end = lastDate(plan);
  if (!plan.start) throw new Error("The plan has no start yet, so nothing can be put on a date.");
  if (date < plan.start) throw new Error(`The plan starts on ${plan.start}, so ${date} is too early. Change when it starts first.`);
  if (end !== null && date > end) throw new Error(`The plan ends on ${end}, so ${date} is too late. Change when it ends first.`);
}
export function withSessions(plan: Plan, sessions: PlanSession[]): Plan {
  if (plan.blocks) throw new Error("This plan is made of blocks. Change the block instead.");
  return { ...plan, sessions } as Plan;
}
/** Null takes it out of the plan. */
function put(plan: Plan, id: string, session: PlanSession | null): Plan {
  const sessions = sessionsOf(plan).flatMap((s) => (s.id !== id ? [s] : session ? [session] : []));
  if (!sessions.length) throw new Error("That is the last session in the plan. Delete the plan instead.");
  return withSessions(plan, sessions);
}
/** On these days and no others. None takes it out of the plan. */
function onDays(plan: Plan, session: PlanSession, days: number[], every?: number): Plan {
  const places = days.map((d) => (every ? d % every : d));
  if (new Set(places).size < days.length) throw new Error("The same session is already planned on that day.");
  return put(plan, session.id, days.length ? { ...contentsOf(session), days: [...days].sort((a, b) => a - b), ...(every && { every, ...(session.except && { except: session.except }) }) } : null);
}

/** With `every`, each time it repeats. Where the days are listed, that is the same weekday from then on. */
const together = (day: number) => (d: number) => d >= day && (d - day) % 7 === 0;
const inWeek = (weekdays: Weekday[]) => WEEKDAYS.filter((w) => weekdays.includes(w));

/** A session that was simply missed does not change the plan, so that plan and log can be compared. */
function notMissed(id: string, date: string, today: string) {
  if (date < today) throw new Error(`${id} on ${date} is over. The plan stays as it was, and the log shows it was not done.`);
}

/** A session that was missed, on a day to come. */
export function planAgain(plan: Plan, session: PlanSession, to: string, today: string): Plan {
  notMissed(session.id, to, today);
  if (occurrences(plan, to, to).some((o) => o.session.id === session.id)) throw new Error("The same session is already planned on that day.");
  return addSession(plan, session, to, false);
}

/** Only this one, unless `every`. One that was missed stays, and is planned again on the new date. One time of a session that repeats is skipped, and done as a session of its own on the new date. */
export function moveSession(plan: Plan, id: string, from: string, to: string, every: boolean, today: string): Plan {
  const session = on(plan, id, from);
  if (from === to) return plan;
  inside(plan, to);
  // Made before the other is taken out, so it is checked against the plan as it is.
  const again = every ? plan : planAgain(plan, session, to, today);
  if (!every && from < today) return again;
  const by = daysBetween(from, to);
  const day = dayOf(plan, from);
  const { weekdays, days, every: length } = session;
  if (session.date !== undefined) return put(plan, id, { ...session, date: to });
  if (!repeats(session)) return onDays(plan, session, days!.map((d) => ((every ? together(day)(d) : d === day) ? d + by : d)));
  if (!every) return skipSession(again, id, from, false, today);
  // A single time that was skipped is still skipped. Ranges, such as a holiday, stay put.
  const moves = (date: string) => (weekdays ? weekdayIn(date) === weekdayIn(from) : (dayOf(plan, date) - day) % length! === 0);
  const shift = weekdays ? WEEKDAYS.indexOf(weekdayIn(to)) - WEEKDAYS.indexOf(weekdayIn(from)) : by % length!;
  const moved = session.except ? { ...session, except: session.except.map((e) => (typeof e === "string" && moves(e) ? addDays(e, shift) : e)) } : session;
  if (weekdays) {
    if (shift && weekdays.includes(weekdayIn(to))) throw new Error("The same session is already planned on that day.");
    return put(plan, id, { ...moved, weekdays: inWeek(weekdays.map((w) => (w === weekdayIn(from) ? weekdayIn(to) : w))) });
  }
  // Within its own round, so it does not begin rounds later than before.
  return onDays(plan, moved, days!.map((d) => ((day - d) % length! !== 0 ? d : d + shift < 1 ? d + shift + length! : d + shift)), length);
}

export function skipSession(plan: Plan, id: string, date: string, every: boolean, today: string): Plan {
  const session = on(plan, id, date);
  if (!every) notMissed(id, date, today);
  const { weekdays, days, every: length } = session;
  if (session.date !== undefined) return put(plan, id, null);
  if (!every && repeats(session)) return put(plan, id, except(session, date, date));
  if (weekdays) {
    const left = weekdays.filter((w) => w !== weekdayIn(date));
    return put(plan, id, left.length ? { ...session, weekdays: left } : null);
  }
  const day = dayOf(plan, date);
  const goes = length ? (d: number) => (day - d) % length === 0 : every ? together(day) : (d: number) => d === day;
  return onDays(plan, session, days!.filter((d) => !goes(d)), length);
}

/** Skips every session that repeats, or only one of them, from one date to another. Days that are over and what is planned for a single date stay. */
export function skipDates(plan: Plan, from: string, to: string, today: string, id?: string): Plan {
  if (to >= from) notMissed("Everything", to, today);
  if (from < today && to >= today) from = today;
  if (id && !repeats(find(plan, id))) throw new Error(`${id} does not repeat, so move it or remove it instead.`);
  return withSessions(plan, sessionsOf(plan).map((s) => (repeats(s) && (!id || s.id === id) ? except(s, from, to) : s)));
}
/** Plans with something that repeats, and that go on at some time between these dates. */
export const activeIn = (plan: Plan, from: string, to: string) =>
  plan.start !== undefined && plan.start <= to && (lastDate(plan) ?? from) >= from && sessionsOf(plan).some(repeats);

/**
 * Everything from a date on, moved by the days between the two. For when a week was
 * lost. As when `start` moves, weekdays and dates stay put, but weekday sessions in
 * the days ahead that are lost are skipped. Those that were missed stay.
 */
export function shiftPlan(plan: Plan, from: string, to: string, today: string): Plan {
  if (!plan.start) throw new Error("The plan has not started, so there is nothing to move.");
  if (from === to) return plan;
  const by = daysBetween(from, to);
  if (from <= plan.start) return { ...plan, start: addDays(plan.start, by) };
  inside({ ...plan, end: undefined }, to);
  const day = dayOf(plan, from);
  const later = (d: number) => (d >= day ? d + by : d);
  const next: Plan = { ...plan,
    ...(typeof plan.end === "number" && { end: later(plan.end) }),
    ...(plan.goals && { goals: plan.goals.map((g) => (g.day === undefined ? g : { ...g, day: later(g.day) })) }),
  };
  const end = lastDate(next);
  const taken = sessionsOf(plan).map((s) => s.id);
  const sessions = sessionsOf(plan).flatMap((session): PlanSession[] => {
    const { days, every } = session;
    if (!days && !session.weekdays) return [session];
    if (session.weekdays || (by > 0 && every && by % every === 0)) {
      const first = from < today ? today : from;
      const lost = occurrences(withSessions(next, [session]), first, addDays(to, -1)).length > 0;
      return [lost ? except(session, first, addDays(to, -1)) : session];
    }
    if (!every) return [{ ...session, days: [...new Set(days!.map(later))].sort((a, b) => a - b) }];
    // The rhythm changes on the way, so it is one session until then and another from then on. Days that are over are in the versions before.
    const ahead = days!.map((d) => later(d + Math.max(0, Math.ceil((day - d) / every)) * every)).filter((d) => end === null || dateOf(plan, d) <= end).sort((a, b) => a - b);
    const again = (d: number) => ahead.some((a) => d >= a && (d - a) % every === 0);
    const before = occurrences(withSessions(plan, [session]), today, addDays(from, -1)).map((o) => dayOf(plan, o.date)).filter((d) => !again(d));
    const parts = [...(before.length ? [{ ...contentsOf(session), days: before }] : []), ...(ahead.length ? [{ ...session, days: ahead }] : [])];
    return parts.map((part, i) => {
      const id = i ? freeId(session.id, taken) : session.id;
      if (i) taken.push(id);
      return { ...part, id };
    });
  });
  return withSessions(next, sessions);
}

/** Nothing after this date. What was planned for a later one goes, since the spec does not allow it. */
export function endPlan(plan: Plan, date: string): Plan {
  if (!plan.start || date < plan.start) throw new Error("The plan has not started. Delete it instead.");
  if (plan.blocks) return { ...plan, end: date };
  const sessions = sessionsOf(plan).filter((s) => s.date === undefined || s.date <= date);
  if (!sessions.length) throw new Error("Nothing is left in the plan. Delete it instead.");
  return { ...withSessions(plan, sessions), end: date };
}

/** Whatever its days are. */
export const removeSession = (plan: Plan, id: string): Plan => put(plan, find(plan, id).id, null);

/** Without a date it is done in turn. With `every`, it is done weekly from that date. */
export function addSession(plan: Plan, session: PlanSession, date: string | null, every: boolean): Plan {
  const id = freeId(session.id, sessionsOf(plan).map((s) => s.id));
  if (date) inside(plan, date);
  const schedule = (): Schedule => {
    if (!date) return {};
    if (!every) return { date };
    // A weekday goes for the whole plan, also the weeks that are over.
    return dayOf(plan, date) <= 7 ? { weekdays: [weekdayIn(date)] } : { days: [dayOf(plan, date)], every: 7 };
  };
  return withSessions(plan, [...sessionsOf(plan), { ...contentsOf(session), id, ...schedule() }]);
}

/** New contents, every time or only on one date. That one then becomes a session of its own. */
export function changeSession(plan: Plan, session: PlanSession, date: string | null, today: string): Plan {
  const before = find(plan, session.id);
  if (date) notMissed(session.id, date, today);
  const once = before.date !== undefined || (!repeats(before) && before.days?.length === 1);
  if (!date || once) return put(plan, before.id, { ...contentsOf(session), id: before.id, ...scheduleOf(before) });
  return addSession(skipSession(plan, session.id, date, false, today), session, date, false);
}

const withoutId = ({ id, ...rest }: Omit<PlanSession, keyof Schedule>) => rest;
/** As the spec writes it: what the plan is first, and the sessions last. */
export function inOrder(document: Plan): Plan {
  const { plan, version, description, packs, start, end, goals, blocks, sessions, ...other } = document;
  const ordered = { plan, version, description, packs, start, end, goals, ...other, blocks, sessions: sessions?.map(({ id, ...s }) => ({ id, ...scheduleOf({ id, ...s }), ...withoutId(contentsOf({ id, ...s })) })) };
  return Object.fromEntries(Object.entries(ordered).filter(([, v]) => v !== undefined)) as unknown as Plan;
}
/** Lets a plan use packs that came after it was made. */
export function withPins(plan: Plan, pins: string[]): Plan {
  const name = (pin: string) => pin.split("@")[0];
  return { ...plan, packs: [...plan.packs, ...pins.filter((p) => !plan.packs.some((q) => name(q) === name(p)))] };
}
/** The planned session that a log refers to, as it was last. */
export const plannedSession = (plans: StoredPlan[], planned: string | undefined): PlanSession | undefined =>
  plans.flatMap((p) => [p.plan, ...p.versions.map((v) => v.plan).reverse()]).flatMap((p) => sessionsOf(p).filter((s) => `${p.plan}/${s.id}` === planned))[0];

/** How hard a session is that should not come right after another, on the spec's scale from 1 to 5. */
const HARD = 4;
export interface Clash {
  first: Occurrence;
  second: Occurrence;
}
/** Hard sessions on the same day or in a row, across all plans. Sessions that do not say how hard they are count for nothing. */
export function clashes(plans: Plan[], from: string, to: string): Clash[] {
  const hard = plans.flatMap((p) => occurrences(p, addDays(from, -1), to)).filter((o) => (o.session.effort ?? 0) >= HARD).sort(byDate);
  return hard.flatMap((second, i) => hard.slice(0, i).filter((first) => second.date >= from && daysBetween(first.date, second.date) <= 1).map((first) => ({ first, second })));
}

export interface Change {
  kind: "added" | "removed" | "moved" | "changed";
  /** The session as it is after the change, or before if it is gone. */
  session: PlanSession;
  date?: string;
  to?: string;
}
/** One time of a session that was moved is a session of its own, with the same contents. */
const movedFrom = (now: PlanSession, before: PlanSession) =>
  now.id.replace(/_\d+$/, "") === before.id.replace(/_\d+$/, "") && JSON.stringify({ ...contentsOf(now), id: "" }) === JSON.stringify({ ...contentsOf(before), id: "" });
/** What is different in the weeks ahead, so a change by the AI can be checked at a glance. */
export function changesBetween(before: Plan, after: Plan, today: string, days = 56): Change[] {
  const ahead = (plan: Plan) => occurrences(plan, today, addDays(today, days));
  const key = (o: Occurrence) => `${o.session.id} ${o.date}`;
  const [old, now] = [ahead(before), ahead(after)];
  const [oldKeys, nowKeys] = [new Set(old.map(key)), new Set(now.map(key))];
  const added = now.filter((o) => !oldKeys.has(key(o)));
  const changes: Change[] = [];
  for (const gone of old.filter((o) => !nowKeys.has(key(o)))) {
    const same = added.findIndex((o) => o.session.id === gone.session.id);
    const at = same >= 0 ? same : added.findIndex((o) => movedFrom(o.session, gone.session));
    if (at >= 0) changes.push({ kind: "moved", session: gone.session, date: gone.date, to: added.splice(at, 1)[0]!.date });
    else changes.push({ kind: "removed", session: gone.session, date: gone.date });
  }
  changes.push(...added.map((o): Change => ({ kind: "added", session: o.session, date: o.date })));
  const contents = (s: PlanSession) => JSON.stringify(contentsOf(s));
  for (const session of sessionsOf(after)) {
    const was = sessionsOf(before).find((s) => s.id === session.id);
    if (was && contents(was) !== contents(session)) changes.push({ kind: "changed", session });
  }
  return changes.sort((a, b) => ((a.date ?? "9") < (b.date ?? "9") ? -1 : 1));
}

/** What a saved change did, for when nobody said. */
export function summaryOf(before: Plan, after: Plan): string {
  const name = (s: PlanSession) => s.id.replaceAll("_", " ");
  const [old, now] = [sessionsOf(before), sessionsOf(after)];
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const list = (what: string, sessions: PlanSession[]) => (sessions.length > 3 ? `${what} ${sessions.length} sessions` : sessions.length ? `${what} ${sessions.map(name).join(", ")}` : "");
  const parts = [
    list("added", now.filter((s) => !old.some((o) => o.id === s.id))),
    list("removed", old.filter((o) => !now.some((s) => s.id === o.id))),
    list("changed", now.filter((s) => old.some((o) => o.id === s.id && !same(o, s)))),
    ...(["start", "end", "description", "goals", "blocks"] as const).map((k) => (same(before[k], after[k]) ? "" : `changed the ${k}`)),
  ].filter(Boolean).join(", ");
  return parts ? parts[0]!.toUpperCase() + parts.slice(1) : "Saved without changes to the sessions";
}
