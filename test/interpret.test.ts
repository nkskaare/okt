import { threadBefore } from "../web/thread.ts";
import { describe, expect, test } from "vitest";
import { formatAmount, parseAmount, parseEffort } from "../src/core/units.ts";
import { startOf } from "../src/core/time.ts";
import { MY_PACK, ZONE, answer, entry, say, setup, spec } from "./helpers.ts";

test.each([
  ["35", "mass", "", 35], ["7,5", "mass", "kg", 7.5], ["20", "length", "mm", 0.02], ["100", "mass", "lb", 45.359237],
  ["27:30", "time", "", 1650], ["1:10:00", "time", "", 4200], ["1.5", "time", "h", 5400], ["32", "temperature", "F", 0], ["-20", "mass", "kg", -20],
])("%s %s %s is stored as %d", (text, dimension, unit, stored) => {
  expect(parseAmount(text, dimension, unit, spec.dimensions)).toBeCloseTo(stored, 9);
});

test("amounts that cannot be read are refused", () => {
  for (const [text, dimension, unit] of [["a few", "count", ""], ["5", "mass", "stone"], ["27:30", "mass", ""], ["1e3", "count", ""], ["5", "count", "kg"]] as const) {
    expect(() => parseAmount(text, dimension, unit, spec.dimensions)).toThrow();
  }
});

test("effort is a step, its name, or a rating out of 10", () => {
  for (const [said, stored] of [["4", 4], ["Hard", 4], ["active rest", 1], ["7/10", 4], ["4 / 10", 2], ["8", 4], ["10", 5]] as const) expect(parseEffort(said, spec.dimensions)).toBe(stored);
  for (const said of ["3.5", "0", "11", "tough", "", "0/10"]) expect(() => parseEffort(said, spec.dimensions)).toThrow();
});

test("shown amounts read back the same", () => {
  for (const [value, dimension, showAs] of [[1650, "time"], [4200, "time"], [5, "time"], [12.5, "time"], [0.02, "length", "mm"], [3.3333333, "speed", "km/h"]] as const) {
    const { text, unit } = formatAmount(value, dimension, showAs, spec.dimensions);
    expect(parseAmount(text, dimension, unit, spec.dimensions)).toBeCloseTo(value, 6);
  }
  expect(formatAmount(4205, "time", undefined, spec.dimensions).text).toBe("1:10:05");
});

test("start gets the offset of that day, or stays a date", () => {
  expect(startOf("2026-12-30", "17:30", ZONE)).toBe("2026-12-30T17:30+01:00");
  expect(startOf("2026-07-01", "17:30", ZONE)).toBe("2026-07-01T17:30+02:00");
  expect(startOf("2026-12-30", "17:30", "UTC")).toBe("2026-12-30T17:30+00:00");
  expect(startOf("2026-12-30", "", ZONE)).toBe("2026-12-30");
});

describe("words to a draft", () => {
  test("the example from the spec", async () => {
    const text = "Leg extensions, 35 kilos, 10 reps, 2 sets";
    const { diary } = setup([answer({ sport: "strength", entries: [entry("core/leg_extension", [{ reps: "10", load: "35 kg" }, { reps: "10", load: "35 kg" }], { heard: text })] })]);
    expect(await diary.interpret(say(text), ZONE)).toEqual({
      session: { id: "draft", start: "2026-12-30", sport: "strength", entries: [{ exercise: "core/leg_extension", heard: text, sets: [{ reps: 10, load: 35 }, { reps: 10, load: 35 }] }] },
      questions: [], aliases: [], problems: [], unsaid: [],
    });
  });

  test("everything a session can hold", async () => {
    const { diary } = setup([answer({
      date: "2026-12-29", time: "17:30", sport: "climbing", duration: { value: "1.5", unit: "h" }, body_mass: { value: "75", unit: "kg" }, effort: "7/10",
      sensors: [{ dimension: "heart_rate", average: "150", max: "", source: "watch" }],
      entries: [
        entry("climbing/boulder", [{ grade: "my/my_gym:blue", attempts: "3", result: "send" }], { tags: ["warmup"] }),
        entry("climbing/finger_pull_up", [{ reps: "5", edge_depth: "20 mm", rest: "2 min" }], { superset: "a", notes: "Elbow hurt" }),
        entry("core/pull_up", [{ reps: "8", added_load: "-20 kg", side: "both" }], { superset: "a" }),
      ],
    })]);
    await diary.addPack(MY_PACK);
    const text = "yesterday 17:30, 1.5 h, 75 kg, effort 7 of 10, pulse 150, blue on try 3, 5 on 20 mm, rest 2 min, 8 with 20 kg help";
    const { session, bodyMass, problems, unsaid } = await diary.interpret(say(text), ZONE);
    expect(problems).toEqual([]);
    expect(unsaid).toEqual([]);
    expect(bodyMass).toBe(75);
    expect(session).toMatchObject({
      start: "2026-12-29T17:30+01:00", duration: 5400, effort: 4,
      sensors: [{ dimension: "heart_rate", average: 150, source: "watch" }],
      entries: [
        { exercise: "climbing/boulder", tags: ["warmup"], sets: [{ grade: { scale: "my/my_gym", level: "blue" }, attempts: 3, result: "send" }] },
        { group: [{ notes: "Elbow hurt", sets: [{ reps: 5, edge_depth: 0.02, rest: 120 }] }, { sets: [{ reps: 8, added_load: -20, side: "both" }] }] },
      ],
    });
  });

  test("a guessed number is pointed out, a said one is not", async () => {
    const { diary } = setup([answer({ entries: [entry("core/pull_up", [{ reps: "5" }])] }), answer({ entries: [entry("core/pull_up", [{ reps: "5" }])] })]);
    expect((await diary.interpret(say("a handful of pull-ups"), ZONE)).unsaid).toEqual(["pull up, reps: 5"]);
    expect((await diary.interpret(say("fem pull-ups"), ZONE)).unsaid).toEqual([]);
  });

  test("a sensor without a reading is ignored", async () => {
    const { diary } = setup([answer({ sensors: [{ dimension: "heart_rate", average: "", max: "", source: "" }] })]);
    expect((await diary.interpret(say("hello"), ZONE)).session).toEqual({ id: "draft", start: "2026-12-30" });
  });

  test("invented words do not end up in heard", async () => {
    const { diary } = setup([answer({ entries: [entry("core/pull_up", [{}], { heard: "10 strict pull-ups" })] })]);
    const { session } = await diary.interpret(say("Some pull-ups"), ZONE);
    expect(session.entries).toEqual([{ exercise: "core/pull_up", heard: "Some pull-ups", sets: [{}] }]);
  });

  test("the AI gets one chance to fix a mistake", async () => {
    const wrong = answer({ entries: [entry("core/pull_ups", [{ reps: "5" }])] });
    const right = answer({ entries: [entry("core/pull_up", [{ reps: "5" }])] });
    const fixed = setup([wrong, right]);
    expect((await fixed.diary.interpret(say("5 pull-ups"), ZONE)).problems).toEqual([]);
    expect(fixed.prompts[1]!.user).toContain("unknown exercise core/pull_ups");

    const stubborn = setup([wrong, wrong]);
    expect((await stubborn.diary.interpret(say("5 pull-ups"), ZONE)).problems.map((p) => p.message)).toContain("unknown exercise core/pull_ups");
    await expect(setup(["nonsense", "nonsense"]).diary.interpret(say("5 pull-ups"), ZONE)).rejects.toThrow();
  });

  test("a correction keeps the start and builds on the session", async () => {
    const { diary, prompts } = setup([answer({ entries: [entry("core/pull_up", [{ reps: "12" }], { heard: "10 pull-ups" })] })]);
    const current = { id: "x", start: "2026-12-28T17:00+01:00", sensors: [{ dimension: "heart_rate", file: "a.fit" }], entries: [{ exercise: "core/pull_up", heard: "10 pull-ups", sets: [{ reps: 10 }] }] };
    const { session } = await diary.interpret(say("it was 12"), ZONE, current);
    expect(session).toEqual({ ...current, entries: [{ exercise: "core/pull_up", heard: "10 pull-ups", sets: [{ reps: 12 }] }] });
    expect(prompts[0]!.user).toContain("reps: 10");
  });

  test("the AI sees the user's own pack first, and the aliases", async () => {
    const { diary, store, prompts } = setup([answer()]);
    await diary.addPack(MY_PACK);
    await store.putAlias({ name: "quad machine", exercise: "core/leg_extension" });
    await diary.interpret(say("hello"), ZONE);
    const { system, user } = prompts[0]!;
    expect(system.indexOf("\nmy/box_jump:")).toBeGreaterThan(0);
    expect(system.indexOf("\nmy/box_jump:")).toBeLessThan(system.indexOf("\nclimbing/boulder:"));
    expect(system.indexOf("\nclimbing/boulder:")).toBeLessThan(system.indexOf("\ncore/pull_up:"));
    expect(user).toContain("quad machine = core/leg_extension");
    expect(user).toContain("Wednesday 2026-12-30");
  });
});

test("the sport and place of a session being recorded are kept", async () => {
  const { diary } = setup([answer({ entries: [entry("core/pull_up", [{ reps: "8" }])] })]);
  const current = { id: "draft", start: "2026-12-30T17:30:12+01:00", sport: "strength", place: "my gym" };
  expect((await diary.interpret(say("8 pull-ups"), ZONE, current)).session).toMatchObject(current);
});

test("\"same again\" repeats the last set without an AI", async () => {
  // No answers are prepared, so asking the AI would fail.
  const { diary } = setup();
  const set = { reps: 5, load: 80 };
  const current = { id: "draft", start: "2026-12-30T17:30:12+01:00", entries: [{ exercise: "core/leg_press", sets: [{ reps: 8 }] }, { exercise: "core/back_squat", sets: [set] }] };
  for (const text of ["Same again.", "same", "One more set!", "Samme igjen"]) {
    expect((await diary.interpret(say(text), ZONE, current)).session.entries).toEqual([current.entries[0], { exercise: "core/back_squat", sets: [set, set] }]);
  }
  // Anything more, or nothing to repeat, is for the AI.
  await expect(diary.interpret(say("same again but four"), ZONE, current)).rejects.toThrow();
  await expect(diary.interpret(say("same again"), ZONE)).rejects.toThrow();
  await expect(diary.interpret(say("same again"), ZONE, { ...current, entries: [{ exercise: "core/pull_up", sets: [{}] }] })).rejects.toThrow();
});

test("the AI neither sees nor loses when sets ended, or what was planned", async () => {
  const [first, second] = ["2026-12-30T17:35:00+01:00", "2026-12-30T17:38:00+01:00"];
  const current = { id: "draft", start: "2026-12-30T17:30:12+01:00", planned: "winter/legs", entries: [{ exercise: "core/back_squat", sets: [{ reps: 5, load: 80, end: first }, { reps: 5, load: 80, end: second }] }] };
  const { diary, prompts } = setup([answer({ entries: [entry("core/back_squat", [{ reps: "5", load: "80 kg" }, { reps: "4", load: "80 kg" }, { reps: "3" }])] })]);
  const { session, problems } = await diary.interpret(say("the last was 4, then 3"), ZONE, current);
  expect(problems).toEqual([]);
  expect(session).toMatchObject({ planned: "winter/legs", entries: [{ sets: [{ reps: 5, load: 80, end: first }, { reps: 4, load: 80, end: second }, { reps: 3 }] }] });
  expect((session.entries![0] as { sets: object[] }).sets[2]).toEqual({ reps: 3 });
  expect(prompts[0]!.user).not.toContain("17:35");
  // The same again was done at another time.
  expect((await diary.interpret(say("same again"), ZONE, current)).session.entries).toEqual([{ exercise: "core/back_squat", sets: [...current.entries[0]!.sets, { reps: 5, load: 80 }] }]);
});

test("a question is asked again only when the message was about it", async () => {
  const { diary } = setup([
    answer({ answered: "no", entries: [entry("core/back_squat", [{ reps: "5" }], { heard: "squats, 5" })] }),
    answer({ answered: "yes" }),
    answer({ answered: "no" }),
  ]);
  const thread = [{ from: "user" as const, text: "some push-ups" }, { from: "app" as const, text: "How many push-ups?" }];
  expect(await diary.interpret([...thread, { from: "user", text: "squats, 5" }], ZONE)).toMatchObject({ unanswered: true, questions: [] });
  expect(await diary.interpret([...thread, { from: "user", text: "ten" }], ZONE)).not.toHaveProperty("unanswered");
  // Nothing was asked, so there is nothing to keep.
  expect(await diary.interpret([{ from: "user", text: "squats, 5" }], ZONE)).not.toHaveProperty("unanswered");
});

test("an answer is read with the messages it belongs to, and no others", () => {
  const messages = [
    { id: "a", text: "some push-ups", asked: ["How many?"] },
    { id: "b", text: "squats, 5 at 80" },
    { id: "c", text: "a few", replyTo: "a", asked: ["Roughly?"] },
  ];
  expect(threadBefore({ id: "d", text: "ten", replyTo: "c" }, messages)).toEqual([
    { from: "user", text: "some push-ups" }, { from: "app", text: "How many?" }, { from: "user", text: "a few" }, { from: "app", text: "Roughly?" },
  ]);
  expect(threadBefore(messages[1]!, messages)).toEqual([]);
});
