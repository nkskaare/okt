import type { Plan, PlanSession } from "./types.ts";
import { addDays, daysBetween } from "./time.ts";

// Reading and changing a plan. Every change gives a new plan document that follows
// the spec, and the server validates it like any other.

export const dayOf = (plan: Plan, date: string) => daysBetween(plan.start!, date) + 1;
export const dateOf = (plan: Plan, day: number) => addDays(plan.start!, day - 1);
const inCycle = (day: number, length: number) => ((((day - 1) % length) + length) % length) + 1;

/** One session on one date. */
export interface Occurrence {
  plan: Plan;
  session: PlanSession;
  date: string;
}
/** What a plan with a start says for these dates, both included. */
export function occurrences(plan: Plan, from: string, to: string): Occurrence[] {
  if (!plan.start) return [];
  const [first, last] = [Math.max(1, dayOf(plan, from)), dayOf(plan, to)];
  const found = plan.sessions.flatMap((session) => (session.days ?? []).flatMap((day) => {
    if (!plan.repeat_every) return day >= first && day <= last ? [day] : [];
    const days: number[] = [];
    for (let d = day + Math.max(0, Math.ceil((first - day) / plan.repeat_every)) * plan.repeat_every; d <= last; d += plan.repeat_every) days.push(d);
    return days;
  }).map((day) => ({ plan, session, date: dateOf(plan, day) })));
  return found.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** A logged session that says which planned one it was. */
export interface Logged {
  /** plan/session */
  planned: string;
  date: string;
  id: string;
}
export interface Item extends Occurrence {
  /** What was logged for it. */
  done?: Logged;
}
/** A session done this many days early or late still counts as the planned one. */
const NEAR = 3;
/** All plans together, with what was done. A session that was moved in life but not in the plan goes with the nearest one. */
export function agenda(plans: Plan[], logged: Logged[], from: string, to: string): Item[] {
  const items: Item[] = plans.flatMap((p) => occurrences(p, addDays(from, -2 * NEAR), addDays(to, 2 * NEAR)));
  const same = (item: Item, l: Logged) => !item.done && l.planned === `${item.plan.plan}/${item.session.id}`;
  const left = logged.filter((l) => {
    const item = items.find((i) => i.date === l.date && same(i, l));
    if (item) item.done = l;
    return !item;
  });
  for (const l of left.sort((a, b) => (a.date < b.date ? -1 : 1))) {
    const near = items.filter((i) => same(i, l) && Math.abs(daysBetween(i.date, l.date)) <= NEAR)
      .sort((a, b) => Math.abs(daysBetween(a.date, l.date)) - Math.abs(daysBetween(b.date, l.date)));
    if (near[0]) near[0].done = l;
  }
  return items.filter((i) => i.date >= from && i.date <= to).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** For a plan whose sessions have no days: the one after the last that was done. */
export function nextInTurn(plan: Plan, logged: Logged[]): PlanSession | null {
  const turns = plan.sessions.filter((s) => !s.days);
  const last = logged.filter((l) => turns.some((s) => l.planned === `${plan.plan}/${s.id}`)).sort((a, b) => (a.date < b.date ? -1 : 1)).at(-1);
  return turns.length ? turns[(turns.findIndex((s) => last?.planned === `${plan.plan}/${s.id}`) + 1) % turns.length]! : null;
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

const later = (...dates: string[]) => dates.sort().at(-1)!;
/** How far ahead a repeating plan is written out, in days. */
const YEAR = 364;
/**
 * The spec has no exceptions in a plan that repeats. It says to write such a plan
 * out in full instead, so one time can be moved or left out without the others.
 */
export function writtenOut(plan: Plan, today: string, ...dates: string[]): Plan {
  const { repeat_every: length, ...rest } = plan;
  if (!length) return plan;
  const last = Math.max(length, dayOf(plan, addDays(later(today, plan.start!, ...dates), YEAR)));
  return { ...rest, sessions: plan.sessions.map((s) => {
    if (!s.days) return s;
    const days: number[] = [];
    for (let from = 0; from < last; from += length) days.push(...s.days.map((d) => d + from).filter((d) => d <= last));
    return { ...s, days: days.sort((a, b) => a - b) };
  }) };
}
/** Day 1 is moved back if the date is before it. For plans that do not repeat. */
function startingBy(plan: Plan, date: string): Plan {
  const early = daysBetween(date, plan.start!);
  if (early <= 0) return plan;
  return { ...plan, start: date, sessions: plan.sessions.map((s) => (s.days ? { ...s, days: s.days.map((d) => d + early) } : s)) };
}

function find(plan: Plan, id: string): PlanSession {
  const session = plan.sessions.find((s) => s.id === id);
  if (!session) throw new Error(`The plan has no session called ${id}.`);
  return session;
}
function on(plan: Plan, id: string, date: string) {
  if (!occurrences({ ...plan, sessions: [find(plan, id)] }, date, date).length) throw new Error(`${id} is not planned on ${date}.`);
}
function withSessions(plan: Plan, sessions: PlanSession[]): Plan {
  if (!sessions.length) throw new Error("That is the last session in the plan. Delete the plan instead.");
  return { ...plan, sessions };
}
const setDays = (plan: Plan, id: string, days: number[]): Plan => {
  const unique = [...new Set(days)].sort((a, b) => a - b);
  if (unique.length < days.length) throw new Error("The same session is already planned on that day.");
  return withSessions(plan, plan.sessions.flatMap((s) => (s.id !== id ? [s] : unique.length ? [{ ...s, days: unique }] : [])));
};
/** With `every`, the same weekday from then on, or the same day of each round in a plan that repeats. */
const together = (day: number) => (d: number) => d >= day && (d - day) % 7 === 0;

export function moveSession(plan: Plan, id: string, from: string, to: string, every: boolean, today: string): Plan {
  on(plan, id, from);
  if (from === to) return plan;
  const { repeat_every: length } = plan;
  if (every && length) {
    const day = inCycle(dayOf(plan, from), length);
    return setDays(plan, id, find(plan, id).days!.map((d) => (d === day ? inCycle(dayOf(plan, to), length) : d)));
  }
  const open = startingBy(writtenOut(plan, today, from, to), to);
  const day = dayOf(open, from);
  const moves = every ? together(day) : (d: number) => d === day;
  return setDays(open, id, find(open, id).days!.map((d) => (moves(d) ? d + daysBetween(from, to) : d)));
}

export function skipSession(plan: Plan, id: string, date: string, every: boolean, today: string): Plan {
  on(plan, id, date);
  const { repeat_every: length } = plan;
  if (every && length) return setDays(plan, id, find(plan, id).days!.filter((d) => d !== inCycle(dayOf(plan, date), length)));
  const open = writtenOut(plan, today, date);
  const day = dayOf(open, date);
  const goes = every ? together(day) : (d: number) => d === day;
  return setDays(open, id, find(open, id).days!.filter((d) => !goes(d)));
}

/** Everything from a date on, moved by the days between the two. For when a week was lost. */
export function shiftPlan(plan: Plan, from: string, to: string, today: string): Plan {
  if (!plan.start) throw new Error("The plan has not started, so there is nothing to move.");
  if (from === to) return plan;
  // All of it, so it can go on repeating.
  if (from <= plan.start) return { ...plan, start: addDays(plan.start, daysBetween(from, to)) };
  const open = startingBy(writtenOut(plan, today, from, to), to);
  const day = dayOf(open, from);
  return { ...open, sessions: open.sessions.map((s) => {
    if (!s.days) return s;
    const days = s.days.map((d) => (d >= day ? d + daysBetween(from, to) : d));
    return { ...s, days: [...new Set(days)].sort((a, b) => a - b) };
  }) };
}

/** Whatever its days are. */
export const removeSession = (plan: Plan, id: string): Plan => withSessions(plan, plan.sessions.filter((s) => s !== find(plan, id)));

/** Without a date it is done in turn. In a plan that repeats, `every` is each round. */
export function addSession(plan: Plan, session: PlanSession, date: string | null, every: boolean, today: string): Plan {
  const added = { ...session, id: freeId(session.id, plan.sessions.map((s) => s.id)) };
  if (!date) {
    const { days, ...rest } = added;
    return { ...plan, sessions: [...plan.sessions, rest] };
  }
  if (every && plan.repeat_every) return { ...plan, sessions: [...plan.sessions, { ...added, days: [inCycle(dayOf(plan, date), plan.repeat_every)] }] };
  const open = startingBy(writtenOut(plan, today, date), date);
  return { ...open, sessions: [...open.sessions, { ...added, days: [dayOf(open, date)] }] };
}

/** New contents, on every day it is planned or only on one. That one then becomes a session of its own. */
export function changeSession(plan: Plan, session: PlanSession, date: string | null, today: string): Plan {
  const before = find(plan, session.id);
  const contents = (s: PlanSession): PlanSession => ({ ...session, id: s.id, ...(s.days && { days: s.days }) });
  if (!date || (!plan.repeat_every && before.days?.length === 1)) return { ...plan, sessions: plan.sessions.map((s) => (s === before ? contents(s) : s)) };
  const without = skipSession(plan, session.id, date, false, today);
  return addSession(without, session, date, false, today);
}

/** As the spec writes it: what the plan is first, and the sessions last. */
export function inOrder(document: Plan): Plan {
  const { plan, version, description, packs, start, repeat_every, sessions, ...other } = document;
  return {
    plan, version, ...(description !== undefined && { description }), packs, ...(start !== undefined && { start }), ...(repeat_every !== undefined && { repeat_every }), ...other,
    sessions: sessions.map(({ id, days, ...s }) => ({ id, ...(days && { days }), ...s })),
  };
}
/** Lets a plan use packs that came after it was made. */
export function withPins(plan: Plan, pins: string[]): Plan {
  const name = (pin: string) => pin.split("@")[0];
  return { ...plan, packs: [...plan.packs, ...pins.filter((p) => !plan.packs.some((q) => name(q) === name(p)))] };
}
/** The last date in a plan that ends. */
export function lastDate(plan: Plan): string | null {
  const days = plan.sessions.flatMap((s) => s.days ?? []);
  return plan.start && !plan.repeat_every && days.length ? dateOf(plan, Math.max(...days)) : null;
}
/** The planned session that a log refers to, if the plan still has it. */
export const plannedSession = (plans: Plan[], planned: string | undefined): PlanSession | undefined =>
  plans.flatMap((p) => p.sessions.filter((s) => `${p.plan}/${s.id}` === planned))[0];

export interface Change {
  kind: "added" | "removed" | "moved" | "changed";
  /** The session as it is after the change, or before if it is gone. */
  session: PlanSession;
  date?: string;
  to?: string;
}
/** What is different in the weeks ahead, so a change by the AI can be checked at a glance. */
export function changesBetween(before: Plan, after: Plan, today: string, days = 56): Change[] {
  const ahead = (plan: Plan) => occurrences(plan, today, addDays(today, days));
  const key = (o: Occurrence) => `${o.session.id} ${o.date}`;
  const [old, now] = [ahead(before), ahead(after)];
  const [oldKeys, nowKeys] = [new Set(old.map(key)), new Set(now.map(key))];
  const added = now.filter((o) => !oldKeys.has(key(o)));
  const changes: Change[] = [];
  for (const gone of old.filter((o) => !nowKeys.has(key(o)))) {
    const at = added.findIndex((o) => o.session.id === gone.session.id);
    if (at >= 0) changes.push({ kind: "moved", session: gone.session, date: gone.date, to: added.splice(at, 1)[0]!.date });
    else changes.push({ kind: "removed", session: gone.session, date: gone.date });
  }
  changes.push(...added.map((o): Change => ({ kind: "added", session: o.session, date: o.date })));
  const contents = ({ days: _, ...s }: PlanSession) => JSON.stringify(s);
  for (const session of after.sessions) {
    const was = before.sessions.find((s) => s.id === session.id);
    if (was && contents(was) !== contents(session)) changes.push({ kind: "changed", session });
  }
  return changes.sort((a, b) => ((a.date ?? "9") < (b.date ?? "9") ? -1 : 1));
}
