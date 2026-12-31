import { expect, test } from "vitest";
import { createApp } from "../src/http.ts";
import { ChangeAnswer, type PlanAnswer } from "../src/core/draft-plan.ts";
import { addPlanned, asDone, progress } from "../src/core/planned.ts";
import { addSession, agenda, asId, changesBetween, changeSession, lastDate, moveSession, nextInTurn, occurrences, removeSession, shiftPlan, skipSession, writtenOut } from "../src/core/plans.ts";
import { formatLevels, formatTarget, parseLevels, parseTarget } from "../src/core/targets.ts";
import type { Plan, PlanSession, Session } from "../src/core/types.ts";
import { toYaml } from "../src/core/yaml.ts";
import { answer, entry, say, setup, spec, ZONE } from "./helpers.ts";

const TODAY = "2026-12-30"; // A Wednesday.
const strength: PlanSession = { id: "strength", days: [1, 4], sport: "strength", entries: [
  { exercise: "core/back_squat", sets: [{ reps: 5, load: 100, rest: 180 }, { reps: 5, load: 100, rest: 180 }] },
  { group: [{ exercise: "core/pull_up", sets: [{ reps: { from: 6, to: 8 } }] }, { exercise: "core/push_up", sets: [{ reps: 15 }] }] },
] };
const weekly: Plan = { plan: "winter_base", version: "0.1", packs: ["core@0.1", "running@0.1"], start: "2026-12-21", repeat_every: 7, sessions: [
  strength,
  { id: "long_run", days: [7], sport: "running", duration: { from: 3600, to: 5400 } },
] };
const dates = (plan: Plan, from = "2026-12-28", to = "2027-01-10") => occurrences(plan, from, to).map((o) => `${o.date} ${o.session.id}`);
const WEEKS = ["2026-12-28 strength", "2026-12-31 strength", "2027-01-03 long_run", "2027-01-04 strength", "2027-01-07 strength", "2027-01-10 long_run"];
const valid = (plan: Plan) => expect(spec.validate(toYaml(plan), spec.packs)).toEqual([]);

test("a plan gives sessions by date, and repeats", () => {
  expect(dates(weekly)).toEqual(WEEKS);
  expect(dates(weekly, "2026-12-01", "2026-12-21")).toEqual(["2026-12-21 strength"]);
  const { repeat_every, ...once } = weekly;
  expect(dates(once)).toEqual([]);
  expect(lastDate(once)).toBe("2026-12-27");
  expect(lastDate(weekly)).toBeNull();
  valid(weekly);
});

test("one session can move or go without the others, though the plan repeats", () => {
  const moved = moveSession(weekly, "strength", "2026-12-31", "2027-01-01", false, TODAY);
  expect(dates(moved)).toEqual(WEEKS.with(1, "2027-01-01 strength"));
  // What was done before is as it was, and it goes on for a year.
  expect(dates(moved, "2026-12-21", "2026-12-27")).toEqual(dates(weekly, "2026-12-21", "2026-12-27"));
  expect(dates(moved, "2027-12-20", "2027-12-26")).toEqual(dates(weekly, "2027-12-20", "2027-12-26"));
  expect(moved.repeat_every).toBeUndefined();
  valid(moved);
  const skipped = skipSession(moved, "long_run", "2027-01-03", false, TODAY);
  expect(dates(skipped)).toEqual(WEEKS.with(1, "2027-01-01 strength").toSpliced(2, 1));
  valid(skipped);
  expect(() => skipSession(weekly, "strength", "2026-12-30", false, TODAY)).toThrow("not planned");
  expect(() => moveSession(weekly, "strength", "2026-12-28", "2026-12-31", false, TODAY)).toThrow("already planned");
});

test("every week can change, and the plan still repeats", () => {
  const moved = moveSession(weekly, "strength", "2026-12-31", "2027-01-01", true, TODAY);
  expect(moved).toMatchObject({ repeat_every: 7, sessions: [{ days: [1, 5] }, {}] });
  expect(skipSession(weekly, "strength", "2027-01-04", true, TODAY)).toMatchObject({ repeat_every: 7, sessions: [{ days: [4] }, {}] });
  // Written out, it goes for that weekday from then on.
  const open = writtenOut(weekly, TODAY);
  expect(dates(moveSession(open, "strength", "2027-01-07", "2027-01-08", true, TODAY), "2026-12-28", "2027-01-17")).toEqual([
    ...WEEKS.with(4, "2027-01-08 strength"), "2027-01-11 strength", "2027-01-15 strength", "2027-01-17 long_run"]);
});

test("the rest of the plan can be pushed back", () => {
  const pushed = shiftPlan(weekly, "2026-12-31", "2027-01-07", TODAY);
  expect(dates(pushed, "2026-12-28", "2027-01-14")).toEqual(["2026-12-28 strength", "2027-01-07 strength", "2027-01-10 long_run", "2027-01-11 strength", "2027-01-14 strength"]);
  valid(pushed);
  expect(shiftPlan(weekly, "2026-12-21", "2027-01-04", TODAY)).toEqual({ ...weekly, start: "2027-01-04" });
});

test("sessions can be added, changed and removed", () => {
  const bike: PlanSession = { id: "strength", sport: "cycling" };
  const added = addSession(weekly, bike, "2027-01-02", false, TODAY);
  expect(dates(added)).toEqual(WEEKS.toSpliced(2, 0, "2027-01-02 strength_2"));
  valid(added);
  expect(addSession(weekly, bike, "2027-01-02", true, TODAY)).toMatchObject({ repeat_every: 7, sessions: [{}, {}, { id: "strength_2", days: [6] }] });
  const before = addSession(weekly, bike, "2026-12-19", false, TODAY);
  expect(before.start).toBe("2026-12-19");
  expect(dates(before)).toEqual(WEEKS);

  const light = { ...strength, notes: "Light today" };
  expect(changeSession(weekly, light, null, TODAY).sessions[0]).toEqual(light);
  const once = changeSession(weekly, light, "2026-12-31", TODAY);
  expect(dates(once)).toEqual(WEEKS.with(1, "2026-12-31 strength_2"));
  expect(once.sessions.map((s) => s.notes)).toEqual([undefined, undefined, "Light today"]);
  valid(once);

  expect(removeSession(weekly, "strength").sessions).toHaveLength(1);
  expect(() => removeSession(removeSession(weekly, "strength"), "long_run")).toThrow("last session");
});

test("changes are listed", () => {
  const after = moveSession(skipSession(weekly, "long_run", "2027-01-03", false, TODAY), "strength", "2026-12-31", "2027-01-01", false, TODAY);
  expect(changesBetween(weekly, after, TODAY).map(({ session, ...c }) => ({ id: session.id, ...c }))).toEqual([
    { id: "strength", kind: "moved", date: "2026-12-31", to: "2027-01-01" }, { id: "long_run", kind: "removed", date: "2027-01-03" }]);
});

test("what was logged marks what is done, also a few days late", () => {
  const logged = [{ planned: "winter_base/strength", date: "2026-12-28", id: "a" }, { planned: "winter_base/long_run", date: "2027-01-04", id: "b" }, { planned: "other/strength", date: "2026-12-31", id: "c" }];
  expect(agenda([weekly], logged, "2026-12-28", "2027-01-03").map((i) => i.done?.id)).toEqual(["a", undefined, "b"]);
});

test("a plan without days is done in turn", () => {
  const turns: Plan = { plan: "abc", version: "0.1", packs: [], sessions: [{ id: "a" }, { id: "b" }, { id: "c" }] };
  valid(turns);
  const done = (id: string, date: string) => ({ planned: `abc/${id}`, date, id: "" });
  expect(nextInTurn(turns, [])?.id).toBe("a");
  expect(nextInTurn(turns, [done("b", "2026-12-29"), done("a", "2026-12-27")])?.id).toBe("c");
  expect(nextInTurn(turns, [done("c", "2026-12-29")])?.id).toBe("a");
  expect(nextInTurn(weekly, [])).toBeNull();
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
const planAnswer = (over: Partial<PlanAnswer>): PlanAnswer => ({ questions: [], name: "", description: "", start: "", repeat_every: "", sessions: [], ...over });
const change = (over: Partial<ChangeAnswer["changes"][number]>) => ({ action: "move" as const, session: "", date: "", to: "", every: false, contents: [], ...over });
const squats = { exercise: "core/back_squat", tags: [], superset: "", notes: "", sets: [{ times: "4", values: [{ field: "reps", value: "6-8", unit: "", scale: "" }, { field: "load", value: "175", unit: "lb", scale: "" }] }] };

test("words become a plan, with ranges kept", async () => {
  const { diary, prompts } = setup([planAnswer({ name: "Winter base", repeat_every: "7", sessions: [
    { days: ["1", "4"], contents: contents({ name: "Strength", sport: "strength", entries: [squats] }) },
    { days: ["7"], contents: contents({ name: "Long run", sport: "running", duration: { value: "60-90", unit: "min" }, effort: "easy" }) },
  ] })]);
  const { plan, problems, unsaid } = await diary.interpretPlan(say("squats 4 sets of 6-8 at 175 pounds Monday and Thursday, easy long run Sunday, 60 to 90 minutes"), ZONE);
  expect(problems).toEqual([]);
  expect(unsaid).toEqual([]);
  expect(plan).toMatchObject({ plan: "winter_base", repeat_every: 7, sessions: [{ id: "strength", days: [1, 4] }, { id: "long_run", days: [7], duration: { from: 3600, to: 5400 }, effort: 2 }] });
  expect(plan.start).toBeUndefined();
  const [squat] = plan.sessions[0]!.entries!;
  expect(squat).toMatchObject({ sets: Array(4).fill({ reps: { from: 6, to: 8 } }) });
  expect(prompts[0]!.system).toContain("Never use a midpoint");
});

test("numbers the AI came up with are pointed out", async () => {
  const { diary } = setup([planAnswer({ name: "Plan", sessions: [{ days: [], contents: contents({ name: "Strength", entries: [squats] }) }] })]);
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
  expect(dates(plan)).toEqual(WEEKS.toSpliced(1, 1, "2027-01-01 strength", "2027-01-02 easy_ride"));
  expect(plan.sessions[0]!.entries).toEqual(strength.entries);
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
  await expect(diary.addPlan({ ...weekly, sessions: [{ id: "a", days: [9] }] })).rejects.toThrow("starts again after day 7");
  await expect(diary.addPlan({ ...weekly, sessions: [{ id: "a", entries: [{ exercise: "core/nothing", sets: [{}] }] }] })).rejects.toThrow("core/nothing");
  await diary.addPlan(weekly);
  await expect(diary.addPlan(weekly)).rejects.toThrow("already a plan");
  await expect(diary.replacePlan("winter_base", 1, { ...weekly, plan: "other" })).rejects.toThrow("must stay winter_base");
  expect(await diary.replacePlan("winter_base", 1, { ...weekly, description: "New" })).toMatchObject({ revision: 2 });
  await expect(diary.replacePlan("winter_base", 1, weekly)).rejects.toThrow("somewhere else");
  expect((await diary.overview()).plans).toMatchObject([{ revision: 2, plan: { description: "New" } }]);
  expect(await diary.export()).toContain('plan: "winter_base"');
  const { sessions, ...rest } = weekly;
  expect(Object.keys((await diary.replacePlan("winter_base", 2, { sessions, ...rest })).plan)).toEqual(["plan", "version", "packs", "start", "repeat_every", "sessions"]);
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
