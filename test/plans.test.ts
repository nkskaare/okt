import { expect, test } from "vitest";
import { createApp } from "../src/http.ts";
import { ChangeAnswer, type PlanAnswer } from "../src/core/draft-plan.ts";
import { addPlanned, asDone, progress } from "../src/core/planned.ts";
import { activeIn, addSession, agenda, asId, calendar, changesBetween, changeSession, clashes, editions, endPlan, lastDate, moveSession, nextInTurn, occurrences, removeSession, sessionsOf, shiftPlan, skipDates, skipSession, summaryOf, waiting, withoutDrafts } from "../src/core/plans.ts";
import { formatLevels, formatTarget, parseLevels, parseTarget } from "../src/core/targets.ts";
import type { Plan, PlanSession, Session, StoredPlan } from "../src/core/types.ts";
import { toYaml } from "../src/core/yaml.ts";
import { answer, entry, NOW, say, setup, spec, ZONE } from "./helpers.ts";

const TODAY = "2026-12-30"; // A Wednesday.
const strength: PlanSession = { id: "strength", weekdays: ["monday", "thursday"], sport: "strength", entries: [
  { exercise: "core/back_squat", sets: [{ reps: 5, load: 100, rest: 180 }, { reps: 5, load: 100, rest: 180 }] },
  { group: [{ exercise: "core/pull_up", sets: [{ reps: { from: 6, to: 8 } }] }, { exercise: "core/push_up", sets: [{ reps: 15 }] }] },
] };
const weekly: Plan = { plan: "winter_base", version: "0.1", packs: ["core@0.1", "running@0.1"], start: "2026-12-21", sessions: [
  strength,
  { id: "long_run", days: [7], every: 7, sport: "running", duration: { from: 3600, to: 5400 } },
] };
const dates = (plan: Plan, from = "2026-12-28", to = "2027-01-10") => occurrences(plan, from, to).map((o) => `${o.date} ${o.session.id}`);
const WEEKS = ["2026-12-28 strength", "2026-12-31 strength", "2027-01-03 long_run", "2027-01-04 strength", "2027-01-07 strength", "2027-01-10 long_run"];
const valid = (plan: Plan) => expect(spec.validate(toYaml(plan), spec.packs)).toEqual([]);

/** A plan with one session that is done on these days. */
const only = (schedule: Partial<PlanSession>, over: Partial<Plan> = {}) => ({ plan: "x", version: "0.1", packs: [], start: "2026-12-28", sessions: [{ id: "a", ...schedule }], ...over }) as Plan;
const on = (plan: Plan, to = "2027-01-31") => occurrences(plan, "2026-12-01", to).map((o) => o.date.slice(5));

test("each session has its own schedule", () => {
  expect(dates(weekly)).toEqual(WEEKS);
  expect(dates(weekly, "2026-12-01", "2026-12-21")).toEqual(["2026-12-21 strength"]);
  const forms: [Partial<PlanSession>, string[]][] = [
    [{ weekdays: ["friday"] }, ["01-01", "01-08", "01-15", "01-22", "01-29"]],
    [{ days: [1, 4] }, ["12-28", "12-31"]],
    [{ days: [3], every: 10 }, ["12-30", "01-09", "01-19", "01-29"]],
    [{ days: [1, 4], every: 14 }, ["12-28", "12-31", "01-11", "01-14", "01-25", "01-28"]],
    [{ date: "2027-01-10" }, ["01-10"]],
    [{}, []],
  ];
  for (const [schedule, expected] of forms) {
    valid(only(schedule));
    expect(on(only(schedule))).toEqual(expected);
  }
  // Later weeks are found from any date.
  expect(occurrences(only({ days: [3], every: 10 }), "2027-01-10", "2027-01-20").map((o) => o.date)).toEqual(["2027-01-19"]);
  expect(on(only({ weekdays: ["friday"] }, { start: undefined }))).toEqual([]);
});

test("a plan runs until its end, if it has one", () => {
  expect(lastDate(weekly)).toBeNull();
  for (const end of [14, "2027-01-10"]) {
    const plan = only({ weekdays: ["friday"] }, { end });
    valid(plan);
    expect(lastDate(plan)).toBe("2027-01-10");
    expect(on(plan)).toEqual(["01-01", "01-08"]);
  }
  const race = { ...weekly, sessions: [...sessionsOf(weekly), { id: "race", date: "2027-01-09" }] } as Plan;
  const ended = endPlan(race, "2027-01-04");
  valid(ended);
  expect(dates(ended)).toEqual(WEEKS.slice(0, 4));
  expect(sessionsOf(ended).map((s) => s.id)).toEqual(["strength", "long_run"]);
  expect(() => endPlan(only({ date: "2027-01-09" }), "2027-01-04")).toThrow("Delete it");
});

test("moving the start moves days, but not weekdays and dates", () => {
  const later = { start: "2026-12-29" };
  expect(on(only({ days: [2], every: 7 }, later), "2027-01-07")).toEqual(["12-30", "01-06"]);
  expect(on(only({ weekdays: ["friday"] }, later), "2027-01-07")).toEqual(["01-01"]);
  expect(on(only({ date: "2027-01-05" }, later))).toEqual(["01-05"]);
});

test("exceptions are skipped, and stay put when the start moves", () => {
  const plan = only({ days: [1], every: 3, except: ["2026-12-31", { from: "2027-01-06", to: "2027-01-09" }, "2027-01-11"] });
  valid(plan);
  expect(on(plan, "2027-01-16")).toEqual(["12-28", "01-03", "01-12", "01-15"]);
  expect(on({ ...plan, start: "2026-12-30" }, "2027-01-16")).toEqual(["12-30", "01-02", "01-05", "01-14"]);
  expect(spec.validate(toYaml(only({ days: [1], except: ["2026-12-28"] })), spec.packs)).not.toEqual([]);
});

test("one time can be skipped or moved, and the session still repeats", () => {
  const moved = moveSession(weekly, "strength", "2026-12-31", "2027-01-01", false, TODAY);
  expect(dates(moved)).toEqual(WEEKS.with(1, "2027-01-01 strength_2"));
  expect(sessionsOf(moved)).toEqual([{ ...strength, except: ["2026-12-31"] }, sessionsOf(weekly)[1], { ...moved.sessions![2], id: "strength_2", date: "2027-01-01", entries: strength.entries }]);
  expect(moved.sessions![2]).not.toHaveProperty("except");
  valid(moved);
  // Moving it again only changes the date.
  expect(dates(moveSession(moved, "strength_2", "2027-01-01", "2027-01-02", false, TODAY))).toEqual(WEEKS.with(1, "2027-01-02 strength_2"));
  const skipped = skipSession(moved, "long_run", "2027-01-03", false, TODAY);
  expect(dates(skipped)).toEqual(WEEKS.with(1, "2027-01-01 strength_2").toSpliced(2, 1));
  expect(sessionsOf(skipped)[1]).toMatchObject({ days: [7], every: 7, except: ["2027-01-03"] });
  valid(skipped);
  // What does not repeat needs no exception.
  expect(sessionsOf(skipSession(only({ days: [1, 4] }), "a", "2026-12-31", false, TODAY))).toEqual([{ id: "a", days: [1] }]);
  expect(sessionsOf(moveSession(only({ date: "2027-01-05" }), "a", "2027-01-05", "2027-01-06", false, TODAY))).toEqual([{ id: "a", date: "2027-01-06" }]);

  expect(() => skipSession(weekly, "strength", "2026-12-30", false, TODAY)).toThrow("not planned");
  expect(() => skipSession(skipped, "long_run", "2027-01-03", false, TODAY)).toThrow("not planned");
  expect(() => moveSession(weekly, "strength", "2027-01-04", "2027-01-07", false, TODAY)).toThrow("already planned");
  expect(() => moveSession(weekly, "strength", "2026-12-21", "2026-12-20", true, TODAY)).toThrow("too early");
  expect(() => moveSession({ ...weekly, end: 14 }, "strength", "2026-12-31", "2027-01-04", false, TODAY)).toThrow("too late");
});

test("a session that was missed does not change the plan", () => {
  expect(() => skipSession(weekly, "strength", "2026-12-28", false, TODAY)).toThrow("is over");
  expect(() => changeSession(weekly, strength, "2026-12-28", TODAY)).toThrow("is over");
  expect(() => skipDates(weekly, "2026-12-21", "2026-12-27", TODAY)).toThrow("is over");
  // It can be planned again, and the one that was missed stays.
  const again = moveSession(weekly, "strength", "2026-12-28", "2026-12-30", false, TODAY);
  expect(dates(again)).toEqual(WEEKS.toSpliced(1, 0, "2026-12-30 strength_2"));
  expect(sessionsOf(again).slice(0, 2)).toEqual(sessionsOf(weekly));
  expect(() => moveSession(weekly, "strength", "2026-12-28", "2026-12-29", false, TODAY)).toThrow("is over");
  // Only days ahead are skipped.
  expect(sessionsOf(skipDates(weekly, "2026-12-26", "2027-01-02", TODAY))[0]!.except).toEqual([{ from: TODAY, to: "2027-01-02" }]);
  expect(sessionsOf(shiftPlan(weekly, "2026-12-28", "2027-01-04", TODAY))[0]!.except).toEqual([{ from: TODAY, to: "2027-01-03" }]);
  expect(shiftPlan(weekly, "2026-12-22", "2026-12-29", TODAY)).toEqual(weekly);
});

test("a holiday skips everything that repeats", () => {
  const plan = { ...skipSession(weekly, "strength", "2027-01-04", false, TODAY) };
  plan.sessions = [...sessionsOf(plan), { id: "race", date: "2027-01-05" }, { id: "any" }];
  const away = skipDates(plan, "2026-12-31", "2027-01-06", TODAY);
  valid(away);
  expect(dates(away)).toEqual(["2026-12-28 strength", "2027-01-05 race", "2027-01-07 strength", "2027-01-10 long_run"]);
  // The range covers the single date, and the same range again adds nothing.
  expect(sessionsOf(away).map((s) => s.except)).toEqual([[{ from: "2026-12-31", to: "2027-01-06" }], [{ from: "2026-12-31", to: "2027-01-06" }], undefined, undefined]);
  expect(skipDates(away, "2027-01-02", "2027-01-03", TODAY)).toEqual(away);
  expect(sessionsOf(skipDates(weekly, "2027-01-01", "2027-01-04", TODAY, "strength"))[1]).not.toHaveProperty("except");
  expect(() => skipDates(plan, "2027-01-01", "2027-01-08", TODAY, "race")).toThrow("does not repeat");
  expect(() => skipDates(plan, "2027-01-08", "2027-01-01", TODAY)).toThrow("before");
  expect([weekly, { ...weekly, end: 10 }, { ...weekly, start: undefined }, only({ date: "2027-01-02" })].map((p) => activeIn(p as Plan, "2027-01-01", "2027-01-04"))).toEqual([true, false, false, false]);
});

test("every time can change, and the session still repeats", () => {
  const first = (plan: Plan) => sessionsOf(plan)[0];
  expect(first(moveSession(weekly, "strength", "2026-12-31", "2027-01-01", true, TODAY))).toEqual({ ...strength, weekdays: ["monday", "friday"] });
  expect(first(skipSession(weekly, "strength", "2027-01-04", true, TODAY))).toEqual({ ...strength, weekdays: ["thursday"] });
  expect(() => moveSession(weekly, "strength", "2026-12-31", "2027-01-04", true, TODAY)).toThrow("already planned");
  // One time that was skipped still is, but a holiday stays where it is.
  const skips = { ...strength, except: ["2027-01-07", { from: "2027-01-14", to: "2027-01-15" }] };
  expect(first(moveSession({ ...weekly, sessions: [skips] }, "strength", "2026-12-31", "2027-01-01", true, TODAY))?.except).toEqual(["2027-01-08", { from: "2027-01-14", to: "2027-01-15" }]);
  expect(first(moveSession(only({ days: [1], every: 3, except: ["2026-12-31"] }), "a", "2027-01-03", "2027-01-04", true, TODAY))).toEqual({ id: "a", days: [2], every: 3, except: ["2027-01-01"] });
  const often = only({ days: [1, 4], every: 7 });
  expect(first(moveSession(often, "a", "2027-01-07", "2027-01-08", true, TODAY))).toEqual({ id: "a", days: [1, 5], every: 7 });
  expect(first(moveSession(often, "a", "2027-01-04", "2027-01-03", true, TODAY))).toEqual({ id: "a", days: [4, 7], every: 7 });
  expect(first(skipSession(often, "a", "2027-01-04", true, TODAY))).toEqual({ id: "a", days: [4], every: 7 });
  // Listed one by one, it goes for that weekday from then on.
  expect(first(moveSession(only({ days: [1, 8, 10, 15] }), "a", "2027-01-04", "2027-01-05", true, TODAY))).toEqual({ id: "a", days: [1, 9, 10, 16] });
});

test("the rest of the plan can be pushed back, but weekdays stay", () => {
  const plan: Plan = { ...weekly, end: 84, goals: [{ id: "g", day: 42, exercise: "core/pull_up", target: { reps: { from: 10 } } }] };
  valid(plan);
  const pushed = shiftPlan(plan, "2026-12-31", "2027-01-07", TODAY);
  valid(pushed);
  expect(dates(pushed, "2026-12-28", "2027-01-17")).toEqual(["2026-12-28 strength", "2027-01-07 strength", "2027-01-10 long_run", "2027-01-11 strength", "2027-01-14 strength", "2027-01-17 long_run"]);
  // A whole number of rounds is only skipped. Nothing is listed day by day.
  expect(sessionsOf(pushed)).toEqual(sessionsOf(weekly).map((s) => ({ ...s, except: [{ from: "2026-12-31", to: "2027-01-06" }] })));
  // Otherwise the rhythm changes, and it is a new session from then on.
  const third = shiftPlan(only({ days: [1, 2], every: 4 }), "2027-01-02", "2027-01-04", TODAY);
  valid(third);
  expect(sessionsOf(third)).toEqual([{ id: "a", days: [5] }, { id: "a_2", days: [8, 11], every: 4 }]);
  expect(on(third, "2027-01-13")).toEqual(["01-01", "01-04", "01-07", "01-08", "01-11", "01-12"]);
  const earlier = shiftPlan(only({ days: [1], every: 7 }), "2027-01-11", "2027-01-04", TODAY);
  expect(on(earlier, "2027-01-20")).toEqual(["01-04", "01-11", "01-18"]);
  const short = shiftPlan(only({ days: [1], every: 7 }, { end: "2027-01-12" }), "2027-01-11", "2027-01-14", TODAY);
  valid(short);
  expect(on(short)).toEqual(["01-04"]);
  expect(pushed).toMatchObject({ end: 91, goals: [{ day: 49 }] });
  expect(occurrences(pushed, "2027-03-15", "2027-03-31").at(-1)!.date).toBe(lastDate(pushed));
  expect(shiftPlan(weekly, "2026-12-21", "2027-01-04", TODAY)).toEqual({ ...weekly, start: "2027-01-04" });
});

test("sessions can be added, changed and removed", () => {
  const bike: PlanSession = { id: "strength", sport: "cycling" };
  const added = addSession(weekly, bike, "2027-01-02", false);
  expect(dates(added)).toEqual(WEEKS.toSpliced(2, 0, "2027-01-02 strength_2"));
  // Once is a date, so nothing else has to change.
  expect(sessionsOf(added)).toEqual([...sessionsOf(weekly), { id: "strength_2", sport: "cycling", date: "2027-01-02" }]);
  valid(added);
  // Not in the weeks that are over.
  expect(sessionsOf(addSession(weekly, bike, "2027-01-02", true))[2]).toMatchObject({ days: [13], every: 7 });
  expect(sessionsOf(addSession(weekly, bike, "2026-12-26", true))[2]).toMatchObject({ weekdays: ["saturday"] });
  expect(() => addSession(weekly, bike, "2026-12-19", false)).toThrow("too early");

  const light = { ...strength, notes: "Light today" };
  expect(sessionsOf(changeSession(weekly, light, null, TODAY))[0]).toEqual(light);
  const once = changeSession(weekly, light, "2026-12-31", TODAY);
  expect(dates(once)).toEqual(WEEKS.with(1, "2026-12-31 strength_2"));
  expect(sessionsOf(once).map((s) => s.notes)).toEqual([undefined, undefined, "Light today"]);
  valid(once);

  expect(removeSession(weekly, "strength").sessions).toHaveLength(1);
  expect(() => removeSession(removeSession(weekly, "strength"), "long_run")).toThrow("last session");
});

test("hard sessions in a row are found across plans", () => {
  const climbing = only({ weekdays: ["tuesday"], effort: 5 });
  const running = only({ days: [1, 3, 9], effort: 4 }, { plan: "y" });
  const found = (...plans: Plan[]) => clashes(plans, "2026-12-29", "2027-01-10").map(({ first, second }) => [first, second].map((o) => `${o.plan.plan} ${o.date.slice(5)}`).join(", "));
  expect(found(climbing, running)).toEqual(["y 12-28, x 12-29", "x 12-29, y 12-30", "x 01-05, y 01-05"]);
  expect(found(climbing)).toEqual([]);
  // Nobody said how hard these are.
  expect(found(climbing, only({ days: [3] }, { plan: "y" }))).toEqual([]);
  expect(found({ ...climbing, end: 1 }, running)).toEqual([]);
});

test("a block waits until the one before it is over", () => {
  const whole = { plan: "sub_40", version: "0.1", packs: [], start: "2026-12-01", blocks: ["base", "speed"] } as Plan;
  valid(whole);
  const block = (plan: string, over: Partial<Plan> = {}) => only({ weekdays: ["monday"] }, { plan, start: undefined, ...over });
  const waits = (...plans: Plan[]) => waiting(plans, TODAY).map((p) => p.plan);
  expect(waits({ ...whole, start: undefined }, block("base"), block("speed"))).toEqual(["sub_40"]);
  expect(waits(whole, block("base"), block("speed"))).toEqual(["base"]);
  expect(waits(whole, block("base", { start: "2026-12-01" }), block("speed"))).toEqual([]);
  expect(waits(whole, block("base", { start: "2026-12-01", end: 20 }), block("speed"))).toEqual(["speed"]);
  expect(occurrences(whole, "2026-12-01", "2027-02-01")).toEqual([]);
  expect(() => addSession(whole, { id: "a" }, null, false)).toThrow("blocks");
});

test("old forms are not accepted, and the server says what is stored in one", async () => {
  const old = { ...weekly, repeat_every: 7 } as Plan;
  const { diary, store } = setup();
  await expect(diary.addPlan(old)).rejects.toThrow("repeat_every");
  await store.addPlan(old, NOW.toISOString());
  expect((await diary.misfits()).join()).toContain("plan winter_base");
});

test("changes are listed", () => {
  const after = moveSession(skipSession(weekly, "long_run", "2027-01-03", false, TODAY), "strength", "2026-12-31", "2027-01-01", false, TODAY);
  expect(changesBetween(weekly, after, TODAY).map(({ session, ...c }) => ({ id: session.id, ...c }))).toEqual([
    { id: "strength", kind: "moved", date: "2026-12-31", to: "2027-01-01" }, { id: "long_run", kind: "removed", date: "2027-01-03" }]);
});

test("what was logged marks what is done, also a few days late", () => {
  const logged = [{ planned: "winter_base/strength", date: "2026-12-28", id: "a" }, { planned: "winter_base/long_run", date: "2027-01-04", id: "b" }, { planned: "other/strength", date: "2026-12-31", id: "c" }];
  expect(agenda([weekly], logged, "2026-12-28", "2027-01-03").map((i) => i.done?.id)).toEqual(["a", undefined, "b"]);
  // Anywhere in the same week, such as after a session got another weekday.
  expect(agenda([only({ weekdays: ["sunday"] })], [{ planned: "x/a", date: "2026-12-28", id: "a" }], "2026-12-28", "2027-01-10").map((i) => i.done?.id)).toEqual(["a", undefined]);
});

test("a plan without days is done in turn", () => {
  const turns: Plan = { plan: "abc", version: "0.1", packs: [], sessions: [{ id: "a" }, { id: "b" }, { id: "c" }] };
  valid(turns);
  const done = (id: string, date: string) => ({ planned: `abc/${id}`, date, id: "" });
  expect(nextInTurn(turns, [], TODAY)?.id).toBe("a");
  expect(nextInTurn(turns, [done("b", "2026-12-29"), done("a", "2026-12-27")], TODAY)?.id).toBe("c");
  expect(nextInTurn(turns, [done("c", "2026-12-29")], TODAY)?.id).toBe("a");
  expect(nextInTurn(weekly, [], TODAY)).toBeNull();
  expect(nextInTurn({ ...turns, start: "2027-01-04" }, [], TODAY)).toBeNull();
  expect(nextInTurn({ ...turns, end: "2026-12-29" }, [], TODAY)).toBeNull();
});

test("targets are read and shown", () => {
  const read = (text: string, dimension = "count", unit = "") => parseTarget(text, dimension, unit, spec.dimensions);
  expect([read("8"), read("8-12"), read("8 – 12"), read("8+"), read("≤8"), read("<=8"), read(">= 8")]).toEqual([8, { from: 8, to: 12 }, { from: 8, to: 12 }, { from: 8 }, { to: 8 }, { to: 8 }, { from: 8 }]);
  expect(read("3:00-3:30", "time")).toEqual({ from: 180, to: 210 });
  expect(read("10-12", "distance", "km")).toEqual({ from: 10000, to: 12000 });
  expect(read("-20", "mass")).toBe(-20);
  expect(read("-20--10", "mass")).toEqual({ from: -20, to: -10 });
  expect(() => read("12-8")).toThrow("backwards");
  expect(() => read("some")).toThrow();
  const show = (target: Parameters<typeof formatTarget>[0], dimension: string) => formatTarget(target, dimension, undefined, spec.dimensions).text;
  expect([show({ from: 180, to: 210 }, "time"), show({ from: 8 }, "count"), show({ to: 8 }, "count")]).toEqual(["3:00–3:30", "8+", "≤8"]);
  const levels = ["5+", "6A", "6A+", "6B"];
  expect(["6a+", "6A-6B", "6A+-6B", "≥6A", "<=6A+"].map((t) => parseLevels(t, levels))).toEqual(["6A+", { from: "6A", to: "6B" }, { from: "6A+", to: "6B" }, { from: "6A" }, { to: "6A+" }]);
  expect(parseLevels(formatLevels({ to: "6A" }), levels)).toEqual({ to: "6A" });
  expect(() => parseLevels("7A", levels)).toThrow("not a level");
});

test("IDs are made from names", () => {
  expect([asId("Long run"), asId("Styrke på kjøkkenet"), asId("5 × 1000 m"), asId("Økt 1"), asId("!")]).toEqual(["long_run", "styrke_pa_kjokkenet", "s_5_1000_m", "okt_1", ""]);
});

test("a planned session is followed set by set, and only exact numbers are filled in", () => {
  let session: Session = { id: "draft", start: "2026-12-31T17:00:00+01:00" };
  const next = (index: number) => {
    const added = addPlanned(session, strength, index, "2026-12-31T17:05:00+01:00");
    session = added.session;
    return added;
  };
  expect(next(0)).toMatchObject({ path: [0], set: 0, open: [] });
  // The rest that was planned is not the rest that was taken.
  expect(session.entries).toEqual([{ exercise: "core/back_squat", sets: [{ reps: 5, load: 100, end: "2026-12-31T17:05:00+01:00" }] }]);
  next(0);
  expect(next(1)).toMatchObject({ path: [1, 0], set: 0, open: ["reps"] });
  expect(next(2)).toMatchObject({ path: [1, 1], set: 0, open: [] });
  expect(progress(strength, session).map((p) => p.done)).toEqual([2, 1, 1]);

  const { session: whole, open } = asDone("winter_base", strength, TODAY);
  expect(open).toEqual([{ exercise: "core/pull_up", field: "reps" }]);
  expect(whole).toMatchObject({ planned: "winter_base/strength", sport: "strength", entries: [{ sets: [{ reps: 5, load: 100 }, { reps: 5, load: 100 }] }, { group: [{ sets: [{}] }, { sets: [{ reps: 15 }] }] }] });
  expect(spec.validate(toYaml({ version: "0.1", packs: ["core@0.1"], sessions: [whole] }), spec.packs)).toEqual([]);
});

const none = { value: "", unit: "" };
const contents = (over: Partial<PlanAnswer["sessions"][number]["contents"]>) => ({ name: "", sport: "", place: "", duration: none, effort: "", notes: "", entries: [], ...over });
const planAnswer = (over: Partial<PlanAnswer>): PlanAnswer => ({ questions: [], name: "", description: "", start: "", end: "", sessions: [], ...over });
const planned = (schedule: Partial<PlanAnswer["sessions"][number]>, what: Parameters<typeof contents>[0]) => ({ weekdays: [], days: [], every: "", except: [], date: "", ...schedule, contents: contents(what) });
const change = (over: Partial<ChangeAnswer["changes"][number]>) => ({ action: "move" as const, session: "", date: "", to: "", every: false, contents: [], ...over });
const squats = { exercise: "core/back_squat", tags: [], superset: "", notes: "", sets: [{ times: "4", values: [{ field: "reps", value: "6-8", unit: "", scale: "" }, { field: "load", value: "175", unit: "lb", scale: "" }] }] };

test("words become a plan, with ranges kept", async () => {
  const { diary, prompts } = setup([planAnswer({ name: "Winter base", end: "70", sessions: [
    planned({ weekdays: ["thursday", "monday"] }, { name: "Strength", sport: "strength", entries: [squats] }),
    planned({ days: ["7"], every: "14" }, { name: "Long run", sport: "running", duration: { value: "60-90", unit: "min" }, effort: "easy" }),
  ] })]);
  const { plan, problems, unsaid } = await diary.interpretPlan(say("squats 4 sets of 6-8 at 175 pounds Monday and Thursday, easy long run Sunday, 60 to 90 minutes"), ZONE);
  expect(problems).toEqual([]);
  expect(unsaid).toEqual([]);
  expect(plan).toMatchObject({ plan: "winter_base", end: 70, sessions: [{ id: "strength", weekdays: ["monday", "thursday"] }, { id: "long_run", days: [7], every: 14, duration: { from: 3600, to: 5400 }, effort: 2 }] });
  expect(plan.start).toBeUndefined();
  const [squat] = sessionsOf(plan)[0]!.entries!;
  expect(squat).toMatchObject({ sets: Array(4).fill({ reps: { from: 6, to: 8 } }) });
  expect(prompts[0]!.system).toContain("Never use a midpoint");
});

test("numbers the AI came up with are pointed out", async () => {
  const { diary } = setup([planAnswer({ name: "Plan", sessions: [planned({}, { name: "Strength", entries: [squats] })] })]);
  expect((await diary.interpretPlan(say("make me a strength plan"), ZONE)).unsaid).toEqual(["back squat, sets: 4", "back squat, reps: 6-8", "back squat, load: 175 lb"]);
});

test("a saved plan is changed only where the person said so", async () => {
  const { diary, store, prompts } = setup([
    { questions: [], changes: [change({ session: "strength", date: "2026-12-30", to: "2027-01-01" })] },
    { questions: [], changes: [change({ session: "strength", date: "2026-12-31", to: "2027-01-01" }), change({ action: "add", to: "2027-01-02", contents: [contents({ name: "Easy ride", sport: "cycling" })] })] },
  ]);
  await diary.addPlan(weekly);
  await diary.add({ id: "x", start: "2026-12-28", sport: "strength", planned: "winter_base/strength" });
  const { plan, problems } = await diary.interpretPlan(say("can't do Thursday, Friday instead, and an easy ride on Saturday"), ZONE, weekly, true);
  // The first answer had a date without that session, so it was asked again.
  expect(prompts[1]!.user).toContain("strength is not planned on 2026-12-30");
  expect(prompts[0]!.user).toContain("2026-12-28 Monday: strength (done)\n2026-12-31 Thursday: strength");
  expect(problems).toEqual([]);
  expect(dates(plan)).toEqual(WEEKS.toSpliced(1, 1, "2027-01-01 strength_2", "2027-01-02 easy_ride"));
  expect(sessionsOf(plan)[0]!.entries).toEqual(strength.entries);
  // Only a draft.
  expect((await store.plans())[0]!.plan).toEqual(weekly);
});

test("a question may come without changes", async () => {
  const { diary, prompts } = setup([{ questions: ["Move it to Friday?"], changes: [] }]);
  const draft = await diary.interpretPlan(say("can't train tomorrow"), ZONE, weekly, true);
  expect(draft).toMatchObject({ questions: ["Move it to Friday?"], problems: [], plan: { sessions: weekly.sessions } });
  expect(prompts).toHaveLength(1);
});

test("a session going on is read with its plan in mind", async () => {
  const done = [{ reps: "5", load: "100 kg" }];
  const { diary, prompts } = setup([answer({ entries: [entry("core/back_squat", done)] }), answer({ entries: [entry("core/back_squat", done)] })]);
  await diary.addPlan(weekly);
  const current: Session = { id: "draft", start: "2026-12-31T17:00:00+01:00", planned: "winter_base/strength" };
  const planned = await diary.interpret(say("first set as planned"), ZONE, current);
  expect(prompts[0]!.user).toContain("Planned session:");
  expect(planned).toMatchObject({ unsaid: [], session: { planned: "winter_base/strength" } });
  // Without saying so, they may have done something else.
  expect((await diary.interpret(say("did a set"), ZONE, current)).unsaid).toHaveLength(2);
});

test("plans are validated, and changed only by the one who has the latest", async () => {
  const { diary } = setup();
  await expect(diary.addPlan({ ...weekly, sessions: [{ id: "a", days: [1, 8], every: 7 }] } as Plan)).rejects.toThrow("fall together");
  await expect(diary.addPlan({ ...weekly, sessions: [{ id: "a", entries: [{ exercise: "core/nothing", sets: [{}] }] }] } as Plan)).rejects.toThrow("core/nothing");
  await diary.addPlan(weekly);
  await expect(diary.addPlan(weekly)).rejects.toThrow("already a plan");
  await expect(diary.replacePlan("winter_base", 1, { ...weekly, plan: "other" })).rejects.toThrow("must stay winter_base");
  expect(await diary.replacePlan("winter_base", 1, { ...weekly, description: "New" })).toMatchObject({ revision: 2 });
  await expect(diary.replacePlan("winter_base", 1, weekly)).rejects.toThrow("somewhere else");
  expect((await diary.overview()).plans).toMatchObject([{ revision: 2, plan: { description: "New" } }]);
  expect(await diary.export()).toContain('plan: "winter_base"');
  const { sessions, ...rest } = weekly;
  expect(Object.keys((await diary.replacePlan("winter_base", 2, { sessions, end: 90, ...rest } as Plan)).plan)).toEqual(["plan", "version", "packs", "start", "end", "sessions"]);
  await diary.deletePlan("winter_base", 3);
  expect((await diary.overview()).plans).toEqual([]);
});

test("a plan can be read as text, and saved over HTTP", async () => {
  const { diary } = setup();
  const app = createApp(diary);
  const send = (method: string, path: string, body?: unknown) => app.request(`/api/plans${path}`, { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });
  const read = await send("POST", "/read", { yaml: toYaml(weekly) });
  const plan = await read.json();
  expect(plan).toEqual(weekly);
  expect((await send("POST", "", { plan })).status).toBe(201);
  expect((await send("PUT", "/winter_base", { plan, revision: 1 })).status).toBe(200);
  expect((await send("PUT", "/winter_base", { plan, revision: 1 })).status).toBe(409);
  expect((await send("DELETE", "/winter_base?revision=2")).status).toBe(204);
  for (const yaml of ["pack: x", "", "[", "- 1", "{plan: 5}"]) expect((await send("POST", "/read", { yaml })).status).toBe(422);
  expect((await send("POST", "/interpret", { said: say("hi"), timeZone: ZONE, saved: true })).status).toBe(404);
});

test("the AI sees the other plans, and can end one", async () => {
  const { diary, prompts } = setup([{ questions: [], changes: [change({ action: "end", date: "2027-01-31" })] }]);
  await diary.addPlan(weekly);
  await diary.addPlan(only({ weekdays: ["friday"], effort: 4 }, { plan: "climbing" }));
  const { plan, problems } = await diary.interpretPlan(say("stop at the end of January"), ZONE, weekly, true);
  expect(problems).toEqual([]);
  expect(plan).toEqual({ ...weekly, end: "2027-01-31", packs: plan.packs });
  expect(prompts[0]!.user).toContain("Already planned in other plans:\n2027-01-01 Friday: a, effort 4 (climbing)");
  expect(prompts[0]!.user).not.toContain("(winter_base)");
});

test("the AI can skip a period, for one session or for all training", async () => {
  const { diary } = setup([{ questions: [], changes: [change({ action: "away", date: "2027-01-04", to: "2027-01-07" }), change({ action: "skip", session: "long_run", date: "2027-01-09", to: "2027-01-20" })] }]);
  await diary.addPlan(weekly);
  const { plan, problems, away } = await diary.interpretPlan(say("on holiday Monday to Thursday, and no running until the 20th"), ZONE, weekly, true);
  expect(problems).toEqual([]);
  // The app leaves the same days out of the other plans.
  expect(away).toEqual([{ from: "2027-01-04", to: "2027-01-07" }]);
  expect(dates(plan)).toEqual(WEEKS.slice(0, 3));
});

test("the AI can write exceptions in a new plan", async () => {
  const { diary } = setup([planAnswer({ name: "P", sessions: [planned({ weekdays: ["monday"], except: [{ from: "2027-05-17", to: "" }, { from: "2027-07-01", to: "2027-08-15" }] }, { name: "Strength" })] })]);
  const { plan, problems } = await diary.interpretPlan(say("strength on Mondays, but not 17 May or from 1 July to 15 August"), ZONE);
  expect(problems).toEqual([]);
  expect(sessionsOf(plan)[0]).toMatchObject({ except: ["2027-05-17", { from: "2027-07-01", to: "2027-08-15" }] });
});

/** The same plan, saved at these times with these weekdays. */
const savedAt = (...saves: [string, NonNullable<PlanSession["weekdays"]>[number]][]): StoredPlan => {
  const all = saves.map(([at, weekday], i) => ({ revision: i + 1, at, plan: only({ weekdays: [weekday] }) }));
  return { ...all.at(-1)!, versions: all.slice(0, -1) };
};

test("days that are over follow the plan as it was then", () => {
  const stored = savedAt(["2027-01-05T10:00:00Z", "monday"], ["2027-01-05T11:00:00Z", "tuesday"], ["2027-01-15T22:30:00Z", "friday"], ["2027-01-15T23:30:00Z", "saturday"]);
  const seen = (timeZone: string) => agenda([editions(stored, timeZone)], [{ planned: "x/a", date: "2027-01-06", id: "l" }], "2026-12-28", "2027-01-24").map((i) => `${i.date.slice(5)}${i.done ? " done" : ""}`);
  // The first day's last version also goes for the days before it, and a day goes by its last version.
  expect(seen("UTC")).toEqual(["12-29", "01-05 done", "01-12", "01-16", "01-23"]);
  // In Oslo, the last one was saved on the 16th.
  expect(editions(stored, ZONE).map((e) => e.from)).toEqual(["", "2027-01-15", "2027-01-16"]);
  expect(seen(ZONE)).toEqual(["12-29", "01-05 done", "01-12", "01-15", "01-16", "01-23"]);
});

test("versions that no day ended with need not be sent", () => {
  const stored = savedAt(["2027-01-05T10:01:00Z", "monday"], ["2027-01-05T10:14:00Z", "tuesday"], ["2027-01-05T10:16:00Z", "wednesday"], ["2027-01-05T10:20:00Z", "friday"]);
  const sent = withoutDrafts(stored);
  expect(sent.versions.map((v) => v.revision)).toEqual([2]);
  for (const zone of ["UTC", "Asia/Kathmandu", "America/St_Johns"]) expect(editions(sent, zone)).toEqual(editions(stored, zone));
});

test("every version is kept, and the AI sees what was planned before", async () => {
  let now = new Date("2026-12-28T08:00:00Z");
  const { diary, prompts } = setup([{ questions: ["?"], changes: [] }], { now: () => now });
  await diary.addPlan(weekly);
  now = NOW;
  const tuesdays = moveSession(weekly, "strength", "2026-12-28", "2026-12-29", true, TODAY);
  const saved = await diary.replacePlan("winter_base", 1, tuesdays);
  expect(saved.versions).toEqual([{ revision: 1, at: "2026-12-28T08:00:00.000Z", plan: weekly }]);
  // An undo is a version too.
  await diary.replacePlan("winter_base", 2, weekly);
  expect((await diary.planVersions("winter_base")).map((v) => [v.revision, v.plan])).toEqual([[1, weekly], [2, tuesdays], [3, weekly]]);
  await diary.replacePlan("winter_base", 3, tuesdays);
  await diary.interpretPlan(say("hm"), ZONE, tuesdays, true);
  expect(prompts[0]!.user).toContain("2026-12-28 Monday: strength");
  expect(prompts[0]!.user).not.toContain("2026-12-29 Tuesday: strength");
  expect(prompts[0]!.user).toContain("2027-01-05 Tuesday: strength");
  await expect(diary.planVersions("other")).rejects.toThrow("no longer exists");
});

test("a change nobody described gets a summary", () => {
  const more = addSession({ ...weekly, end: 70 }, { id: "easy_ride" }, "2027-01-02", false);
  expect(summaryOf(weekly, more)).toBe("Added easy ride, changed the end");
  expect(summaryOf(weekly, skipSession(removeSession(weekly, "long_run"), "strength", "2026-12-31", false, TODAY))).toBe("Removed long run, changed strength");
  expect(summaryOf(weekly, weekly)).toBe("Saved without changes to the sessions");
});

test("the calendar has what was planned and everything else that was logged", () => {
  const briefs = [
    { id: "late", date: "2027-01-01", planned: "winter_base/strength" }, { id: "walk", date: "2026-12-30", sport: "walking" },
    { id: "gone", date: "2026-12-29", planned: "deleted/session" }, { id: "after", date: "2027-01-04", sport: "walking" },
  ];
  const { items, others } = calendar([weekly], briefs, "2026-12-28", "2027-01-03");
  expect(items.map((i) => [i.date, i.session.id, i.done?.id])).toEqual([["2026-12-28", "strength", undefined], ["2026-12-31", "strength", "late"], ["2027-01-03", "long_run", undefined]]);
  expect(others.map((b) => b.id)).toEqual(["gone", "walk"]);
  // The planned day is not in the range, but the session still belongs to it.
  expect(calendar([weekly], briefs, "2027-01-01", "2027-01-01").others).toEqual([]);
});

test("the calendar gets every session, in short", async () => {
  const app = createApp(setup().diary);
  const session = { id: "a", start: "2026-12-30T18:00:00+01:00", sport: "strength", duration: 3600, entries: [{ exercise: "core/back_squat", sets: [{ reps: 5, load: 100 }] }] };
  const sent = await app.request("/api/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ session, aliases: [] }) });
  expect(sent.status).toBe(201);
  expect(await (await app.request("/api/calendar")).json()).toEqual([{ id: expect.any(String), date: "2026-12-30", sport: "strength", duration: 3600 }]);
});
