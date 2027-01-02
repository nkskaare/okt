import { expect, test } from "vitest";
import { vocabulary } from "open-exercise-specification";
import { analyse, curveOf, valueAt } from "../src/core/analytics.ts";
import { Definitions } from "../src/core/definitions.ts";
import { hardness, oneRepMax } from "../src/core/hard-sets.ts";
import { readPack } from "../src/core/packs.ts";
import type { Session, StoredMeasurement } from "../src/core/types.ts";
import type { Focus, Slice } from "../src/core/views.ts";
import { BACK, FRONT } from "../web/body-shapes.ts";
import { spec } from "./helpers.ts";

const definitions = new Definitions(spec.packs.map((p) => readPack(p).content));
const run = (sessions: Omit<Session, "id">[], slice: Slice["period"] | Partial<Slice> = "4w", measurements: StoredMeasurement[] = [], today = "2026-12-30", focus?: Focus) => analyse({
  sessions: sessions.map((s, i) => ({ id: String(i), logId: "l", revision: 1, session: { id: String(i), ...s } })),
  measurements, definitionsOf: () => definitions, loadOf: spec.loadOf, dimensions: spec.dimensions, today, focus,
  slice: { sports: [], period: "4w", ...(typeof slice === "string" || "from" in slice ? { period: slice } : slice) },
});
const squat = (start: string, ...sets: Record<string, number | string>[]) => ({ start, sport: "strength", entries: [{ exercise: "core/back_squat", sets }] });
const metric = (a: ReturnType<typeof run>, exercise: string, id: string) => a.exercises.find((e) => e.exercise === exercise)?.metrics.find((m) => m.id === id);

test("weeks start on Monday and the period ends today", () => {
  const a = run([squat("2026-12-07", { reps: 5, load: 100 }), squat("2026-12-06", { reps: 5, load: 10 }), squat("2026-12-31", { reps: 5, load: 1000 })]);
  expect(a).toMatchObject({ from: "2026-12-07", bucket: "week", buckets: ["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"] });
  expect(a.totals).toMatchObject({ sessions: 1, time: 0, distance: 0, load: 500 });
  // 24 days shown, so the 24 days before are compared.
  expect(a.before).toMatchObject({ sessions: 1, time: 0, distance: 0, load: 50 });
  expect(run([squat("2026-11-12", { reps: 1, load: 1 })]).before!.sessions).toBe(0);
  expect(run([squat("2026-11-13", { reps: 1, load: 1 })]).before!.sessions).toBe(1);
});

test("long periods are counted by month", () => {
  const a = run([squat("2025-01-15", { reps: 1, load: 1 }), squat("2026-12-30", { reps: 1, load: 2 })], "all");
  expect(a).toMatchObject({ bucket: "month", before: null });
  expect(a.buckets[0]).toBe("2025-01-01");
  expect(a.buckets).toHaveLength(24);
  expect(a.sports[0]!.perBucket.map((s) => s.load).filter(Boolean)).toEqual([1, 2]);
  expect(run([], "all").buckets).toEqual(["2026-12-28"]);
});

test("sums per sport", () => {
  const a = run([
    { start: "2026-12-28T10:00:00+01:00", sport: "running", duration: 1900, entries: [{ exercise: "running/run", sets: [{ distance: 5000, duration: 1500 }, { distance: 1000, duration: 300 }] }] },
    // No length of the session, so the time of its sets.
    { start: "2026-12-29", sport: "running", entries: [{ exercise: "running/run", sets: [{ distance: 4000, duration: 1200 }] }] },
    { start: "2026-12-30", sport: "strength", entries: [
      { group: [{ exercise: "core/leg_extension", sets: [{ reps: 10, load: 20, side: "both" }] }, { exercise: "core/pull_up", sets: [{ reps: 5 }] }] },
    ] },
    { start: "2026-12-30", sport: "wheelbarrow_racing" },
  ]);
  expect(a.sports.map((s) => s.sport)).toEqual(["running", "strength", "wheelbarrow_racing"]);
  expect(a.sports[0]!.total).toEqual({ sessions: 2, time: 3100, distance: 10000, load: 0, hard: 0 });
  expect(a.sports[1]!.total.load).toBe(400);
  expect(metric(a, "running/run", "pace duration")!.points.map((p) => p.value)).toEqual([300, 300]);
  expect(metric(a, "running/run", "total distance")!.points.map((p) => p.value)).toEqual([6000, 4000]);
  expect(metric(a, "running/run", "best distance")!.points[0]!.value).toBe(5000);
});

test("a view can be of some sports, between two dates and by month", () => {
  const session = (start: string, sport?: string) => ({ start, ...(sport && { sport }) });
  const sessions = [session("2026-10-01", "running"), session("2026-11-10", "x_country_skiing"), session("2026-11-20", "alpine_skiing"), session("2026-11-20"), session("2026-12-20", "alpine_skiing")];
  const skiing = { sports: ["x_country_skiing", "alpine_skiing"] };
  const reading = { id: "r", logId: "l", measurement: { at: "2020-01-01T07:00:00Z", dimension: "body_mass", value: 70 } };
  // Neither other sports nor readings stretch it.
  expect(run(sessions, { ...skiing, period: "all" }, [reading])).toMatchObject({ from: "2026-11-09", totals: { sessions: 3 }, exercises: [] });
  expect(run(sessions, { period: "all" }).totals.sessions).toBe(5);
  const a = run(sessions, { ...skiing, period: { from: "2026-11-15", to: "2026-11-30" }, bucket: "month" });
  expect(a).toMatchObject({ from: "2026-11-15", to: "2026-11-30", buckets: ["2026-11-01"], totals: { sessions: 1 }, before: { sessions: 1 } });
  // Nothing after today.
  expect(run(sessions, { from: "2026-12-01", to: "2027-12-01" })).toMatchObject({ to: "2026-12-30", totals: { sessions: 1 } });
  expect(run(sessions, { from: "2027-01-01" }).totals.sessions).toBe(0);
});

test("every body part can be seen on the body", () => {
  const drawn = new Set([...FRONT, ...BACK].map(([part]) => part));
  expect([...drawn].sort()).toEqual(Object.values(vocabulary.body_parts).flat().sort());
});

test("strength over time, without warm-ups", () => {
  expect(oneRepMax(100, 1)).toBe(100);
  expect(oneRepMax(90, 10)).toBe(120);
  expect(oneRepMax(50, 13)).toBeNull();
  const a = run([
    { ...squat("2026-12-28"), entries: [
      { exercise: "core/back_squat", tags: ["warmup"], sets: [{ reps: 3, load: 200 }] },
      { exercise: "core/back_squat", sets: [{ reps: 10, load: 60 }, { reps: 1, load: 75 }, {}] },
    ] },
  ]);
  expect(metric(a, "core/back_squat", "one_rep_max load")!.points).toEqual([{ date: "2026-12-28", session: "0", value: 80 }]);
  expect(metric(a, "core/back_squat", "best load")!.points[0]!.value).toBe(75);
  // A load is not something to add up on its own.
  expect(metric(a, "core/back_squat", "total load")).toBeUndefined();
  expect(a.bodyParts.find((p) => p.part === "quads")).toMatchObject({ part: "quads", sets: { primary: 3, secondary: 0 }, load: { primary: 675, secondary: 0 } });
  // The warm-up was lifted too.
  expect(a.totals.load).toBe(1275);
});

test("levels", () => {
  const boulder = (grade: string | { scale: string; level: string }, result: string) => ({ grade, result });
  const a = run([{ start: "2026-12-28", sport: "climbing", entries: [{ exercise: "climbing/boulder", sets: [boulder("6A", "send"), boulder("6C", "fail"), boulder("5+", "flash"), boulder({ scale: "climbing/french_route", level: "9a" }, "send")] }] }]);
  const hardest = (id: string) => { const m = metric(a, "climbing/boulder", id)!; return m.levels![m.points[0]!.value]; };
  expect([hardest("level grade"), hardest("level grade send"), hardest("level grade flash")]).toEqual(["6C", "6A", "5+"]);
});

test("pace against pulse, and readings", () => {
  const sensors = [{ dimension: "heart_rate", average: 150 }];
  const entries = [{ exercise: "running/run", sets: [{ distance: 2000, duration: 600 }] }];
  const reading = (at: string, value: number) => ({ id: at, logId: "l", measurement: { at, dimension: "mass", value } });
  const a = run([{ start: "2026-12-28", sport: "running", sensors, entries }, { start: "2026-12-29", sport: "running", entries }], "4w",
    [reading("2026-12-30T07:00:00+01:00", 71), reading("2026-12-24T07:00:00+01:00", 70), reading("2026-12-08T07:00:00+01:00", 50), reading("2026-11-01T07:00:00+01:00", 1)]);
  expect(a.paces).toEqual([{ sport: "running", points: [{ date: "2026-12-28", session: "0", pace: 300, heartRate: 150 }] }]);
  expect(a.readings).toEqual([{ dimension: "mass", points: [
    { at: "2026-12-08T07:00:00+01:00", value: 50, mean: 50 }, { at: "2026-12-24T07:00:00+01:00", value: 70, mean: 70 }, { at: "2026-12-30T07:00:00+01:00", value: 71, mean: 70.5 },
  ] }]);
});

test("a long recording is averaged, and holes stay holes", () => {
  const times = Array.from({ length: 7200 }, (_, i) => i).filter((t) => t < 3000 || t >= 3600);
  const curve = curveOf({ id: "r", format: "fit", start: new Date("2026-12-30T10:00:00Z"), end: new Date("2026-12-30T12:00:00Z"), summary: {}, times, series: { heart_rate: times.map((t) => (t < 60 ? null : 100 + (t % 2))) } });
  expect(curve.step).toBe(15);
  expect(curve.times).toHaveLength(441);
  expect(curve.series.heart_rate![curve.times.indexOf(3000)]).toBeNull();
  expect(curve.series.heart_rate!.slice(3, 5)).toEqual([null, 100.5]);
  const at = (instant: string) => valueAt(curve, "heart_rate", instant);
  expect([at("2026-12-30T11:02:00+01:00"), at("2026-12-30T10:55:00Z"), at("2026-12-30T09:00:00Z"), at("2026-12-30T13:00:00Z")]).toEqual([100.5, null, null, null]);
});

test("bodyweight exercises count with the body weight of that day", () => {
  const weighed = (at: string, value: number) => ({ id: at, logId: "other", measurement: { at, dimension: "body_mass", value } });
  const pullUps = (start: string, ...sets: Record<string, number>[]) => ({ start, entries: [{ exercise: "core/pull_up", sets }] });
  const sessions = [
    pullUps("2026-12-14", { reps: 10 }, {}),
    pullUps("2026-12-21T10:00:00+01:00", { reps: 1, added_load: 10 }, { reps: 2, added_load: -100 }),
    pullUps("2026-12-22", { reps: 2 }),
  ];
  const a = run(sessions, "4w", [weighed("2026-12-22T20:00:00+01:00", 82), weighed("2026-12-21T10:00:00+01:00", 80), weighed("2026-12-21T10:00:01+01:00", 500)]);
  expect(a.totals.load).toBe(90 + 164);
  // The set without reps has nothing to leave out.
  expect(a.unknownLoads).toBe(1);
  expect(metric(a, "core/pull_up", "one_rep_max load")!.points.map((p) => p.value)).toEqual([90, 82 * (1 + 2 / 30)]);
});

const hard = (a: ReturnType<typeof run>, part: string) => a.bodyParts.find((p) => p.part === part)?.hard;
const ASSUMED = hardness(2);

test("a set counts by how close to failure it was", () => {
  expect([hardness(0), hardness(5), hardness(10), hardness(-3)]).toEqual([1, 0.5, 0.25, 1]);
  // The best is 120, so 30 were possible at 60, and 10 at 90.
  const a = run([squat("2026-12-28", { reps: 10, load: 90 }, { reps: 25, load: 60 }, { reps: 5, load: 90 })]);
  expect(hard(a, "quads")!.primary).toBeCloseTo(2);
  expect(hard(a, "hamstrings")).toEqual({ primary: 0, secondary: expect.closeTo(1) });
  expect(a.hardSets).toEqual({ sets: 3, assumed: 0 });
});

test("the best lift is from the 12 weeks up to the set", () => {
  const quads = (...before: string[]) => hard(run([...before.map((d) => squat(d, { reps: 10, load: 90 })), squat("2026-12-28", { reps: 5, load: 90 })], { period: { from: "2026-12-28", to: "2026-12-29" } }), "quads")!.primary;
  expect(quads("2026-10-05")).toBeCloseTo(0.5);
  expect(quads("2026-10-04")).toBeCloseTo(1);
  // A later record changes nothing.
  expect(quads("2026-12-29")).toBeCloseTo(2);
  // Nor does looking at one sport hide a best from another.
  const other = { ...squat("2026-12-20", { reps: 10, load: 90 }), sport: "crossfit" };
  expect(hard(run([other, squat("2026-12-28", { reps: 5, load: 90 })], { sports: ["strength"] }), "quads")!.primary).toBeCloseTo(0.5);
});

test("what cannot be judged is assumed, and endurance is not in sets", () => {
  const one = (exercise: string, ...sets: Record<string, number | string>[]) => run([{ start: "2026-12-28", entries: [{ exercise, sets }] }]);
  // Without a body weight, the load of a pull-up is unknown.
  expect(hard(one("core/pull_up", { reps: 8 }), "lats")!.primary).toBe(ASSUMED);
  expect(one("core/pull_up", { reps: 8 }).hardSets).toEqual({ sets: 1, assumed: 1 });
  expect(hard(one("climbing/boulder", { grade: "6A" }), "forearms")!.primary).toBe(ASSUMED);
  expect(hard(one("core/iron_cross", { duration: 10 }), "chest") ?? hard(one("core/iron_cross", { duration: 10 }), "lats")).toBeDefined();
  for (const [exercise, set] of [["running/run", { distance: 10000, duration: 3000 }], ["football/match", { duration: 3600 }], ["football/match", {}], ["alpine_skiing/ski", { slope: "red" }]] as const) {
    const a = one(exercise, set);
    expect(a.hardSets.sets).toBe(0);
    expect(hard(a, "quads")).toEqual({ primary: 0, secondary: 0 });
  }
  // One leg at a time is one set for both together.
  const leg = (...sides: string[]) => hard(one("core/leg_extension", ...sides.map((side) => ({ reps: 10, load: 20, side }))), "quads")!.primary;
  expect([leg("both"), leg("left", "right"), leg("left")]).toEqual([1, 1, 0.5]);
});

test("the last 7 days against what is usual", () => {
  const sets = (start: string, n: number, exercise = "core/leg_extension") => ({ start, sport: "strength", entries: [{ exercise, sets: Array.from({ length: n }, () => ({ reps: 10, load: 20 })) }] });
  // Today is Wednesday the 30th, so the last 7 days start on the 24th.
  const before = ["2026-12-23", "2026-12-16", "2026-12-09", "2026-12-02"];
  const quads = (recent: number, usual: number[], start = "2026-11-26") => run([sets(start, 0), ...before.map((d, i) => sets(d, usual[i]!)), sets("2026-12-24", recent)].filter((s) => s.entries[0]!.sets.length || s.start === start)).usual;
  const of = (...given: Parameters<typeof quads>) => quads(...given).parts.find((p) => p.part === "quads");
  expect(quads(5, [5, 5, 5, 5])).toMatchObject({ weeks: 4 });
  expect(of(5, [5, 5, 5, 5])).toEqual({ part: "quads", recent: 5, usual: 5, low: 4, high: 6, is: "usual", exercises: [{ exercise: "core/leg_extension", recent: 5, before: 5 }] });
  // Even training has some room, and uneven training more.
  expect([of(6, [5, 5, 5, 5])!.is, of(7, [5, 5, 5, 5])!.is, of(3, [5, 5, 5, 5])!.is]).toEqual(["usual", "more", "less"]);
  expect(of(9, [2, 10, 5, 6])!.is).toBe("more");
  expect(of(8, [2, 10, 5, 6])!.is).toBe("usual");
  // Nothing at all lately is less than usual, and something new is more.
  expect(of(0, [5, 5, 5, 5])).toMatchObject({ recent: 0, is: "less" });
  expect(of(5, [0, 0, 0, 0])).toMatchObject({ usual: 0, is: "more" });
  // A day short of 4 whole weeks before.
  expect(quads(5, [5, 5, 5, 5], "2026-11-27")).toEqual({ weeks: 3, parts: [] });
  expect(run([]).usual).toEqual({ weeks: 0, parts: [] });
});

test("what each exercise gave a body part", () => {
  const session = (start: string, ...entries: [string, number][]) => ({ start, entries: entries.map(([exercise, n]) => ({ exercise, sets: Array.from({ length: n }, () => ({ reps: 10, load: 90 })) })) });
  const a = run([
    session("2026-11-26", ["core/leg_extension", 4]), session("2026-12-10", ["core/leg_extension", 4]),
    session("2026-12-28", ["core/back_squat", 3], ["core/deadlift", 2]),
  ]);
  const quads = a.bodyParts.find((p) => p.part === "quads")!;
  const given = Object.fromEntries(quads.exercises.map((e) => [e.exercise, e]));
  expect(given["core/back_squat"]).toMatchObject({ sets: { primary: 3, secondary: 0 }, load: { primary: 2700 }, hard: { primary: expect.closeTo(3) } });
  expect(given["core/deadlift"]).toMatchObject({ sets: { primary: 0, secondary: 2 }, hard: { primary: 0, secondary: expect.closeTo(1) } });
  for (const measure of ["sets", "load", "hard"] as const) {
    for (const as of ["primary", "secondary"] as const) expect(quads.exercises.reduce((n, e) => n + e[measure][as], 0)).toBeCloseTo(quads[measure][as]);
  }
  // What was not done lately is there too, or "less than usual" would have no explanation.
  const recent = a.usual.parts.find((p) => p.part === "quads")!;
  expect(recent.exercises).toEqual([
    { exercise: "core/back_squat", recent: expect.closeTo(3), before: 0 }, { exercise: "core/deadlift", recent: expect.closeTo(1), before: 0 },
    { exercise: "core/leg_extension", recent: 0, before: expect.closeTo(2) },
  ]);
  expect(recent.recent).toBeCloseTo(4);
});

test("with a body part or an exercise in focus, everything else is about it", () => {
  const sets = (n: number) => Array.from({ length: n }, () => ({ reps: 10, load: 90 }));
  const sessions = [
    { start: "2026-12-28", sport: "strength", duration: 3600, entries: [{ group: [{ exercise: "core/back_squat", sets: sets(3) }, { exercise: "core/bench_press", sets: sets(4) }] }, { exercise: "core/deadlift", sets: sets(2) }] },
    { start: "2026-12-29", sport: "running", duration: 1900, entries: [{ exercise: "running/run", sets: [{ distance: 5000, duration: 1500 }] }] },
    { start: "2026-12-30", sport: "strength", duration: 1000, entries: [{ exercise: "core/bench_press", sets: sets(1) }] },
  ];
  const on = (focus?: Focus) => run(sessions, "4w", [], "2026-12-30", focus);
  const all = on();
  expect(all.totals.hard).toBeCloseTo(10);
  const quads = on({ part: "quads" });
  // The run keeps its time. How much of the first session was squats is not known.
  expect(quads.totals).toEqual({ sessions: 2, time: 1900, distance: 5000, load: 4500, hard: expect.closeTo(3 + 2 * 0.5) });
  expect(quads.sports.map((s) => s.sport).sort()).toEqual(["running", "strength"]);
  expect(quads.sports.find((s) => s.sport === "strength")!.perBucket.at(-1)!.hard).toBeCloseTo(4);
  expect(quads.exercises.map((e) => e.exercise)).toEqual(["core/back_squat", "core/deadlift", "running/run"]);
  // The others are still there to choose.
  const squats = on({ part: "quads", exercise: "core/back_squat" });
  expect(squats.totals).toEqual({ sessions: 1, time: 0, distance: 0, load: 2700, hard: expect.closeTo(3) });
  expect(squats.exercises).toEqual(quads.exercises);
  for (const a of [quads, squats]) expect([a.bodyParts, a.usual]).toEqual([all.bodyParts, all.usual]);
  expect(on({ part: "neck" })).toMatchObject({ totals: { sessions: 0 }, sports: [], exercises: [] });
});
