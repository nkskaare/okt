import { expect, test } from "vitest";
import { suggestExercises } from "../web/exercises.ts";
import type { Pack } from "../src/core/types.ts";

const pack = (pack: string, exercises: Record<string, string>) => ({ pack, version: "0.1", exercises: Object.fromEntries(Object.entries(exercises).map(([id, description]) => [id, { description, fields: { reps: "count" } }])) }) as unknown as Pack;
const packs = [
  pack("climbing", { finger_pull_up: "Pull up on a small edge.", route: "Climb with a rope." }),
  pack("core", { wide_pull_up: "With a wide grip.", pull_up: "Hang from a bar.", bench_press: "Lie down and press a barbell.", deadlift: "Lift a barbell from the floor.", crunch: "Curl up." }),
  pack("running", { run: "Run outdoors." }),
];
const found = (text: string, sport?: string) => suggestExercises(text, packs, sport).map((e) => e.id);

test("exercises are found however they are written", () => {
  for (const text of ["pull up", "Pull-ups", "pullup", "PULLUPS"]) expect(found(text)).toEqual(["core/pull_up", "climbing/finger_pull_up", "core/wide_pull_up"]);
  expect(found("press bench")).toEqual(["core/bench_press"]);
  expect(found("benchpress")).toEqual(["core/bench_press"]);
  expect(found("run")[0]).toBe("running/run");
});

test("a misspelling or what it is done with finds it too", () => {
  expect(found("dedlift")).toEqual(["core/deadlift"]);
  expect(found("barbell")).toEqual(["core/bench_press", "core/deadlift"]);
  expect(found("zzzz")).toEqual([]);
});

test("exercises for the sport come first", () => {
  expect(found("", "running")[0]).toBe("running/run");
  expect(found("", "Strength")[0]).toBe("core/wide_pull_up");
  expect(found("")).toHaveLength(8);
});

test("other names from the pack are found, after an exercise that is called just that", () => {
  const gym = [{ pack: "core", version: "0.1", exercises: {
    romanian_deadlift: { description: "Bend at the hips.", say: { words: ["RDL"] }, fields: { reps: "count" } }, farmers_carry: { say: { words: ["farmer's walk"] }, fields: { load: "mass" } },
    machine_press: { say: { words: ["chest press"] }, fields: { reps: "count" } }, chest_press: { fields: { reps: "count" } },
  } }] as unknown as Pack[];
  const ids = (text: string) => suggestExercises(text, gym).map((e) => e.id);
  expect(ids("rdl")).toEqual(["core/romanian_deadlift"]);
  for (const text of ["farmers walk", "farmer’s walk", "farmer walk"]) expect(ids(text)).toEqual(["core/farmers_carry"]);
  expect(ids("chest press")).toEqual(["core/chest_press", "core/machine_press"]);
});
