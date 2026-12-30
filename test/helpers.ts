import { recordingFiles } from "../src/adapters/recording-files.ts";
import { openExerciseSpecification } from "../src/adapters/specification.ts";
import { Diary, type Outside } from "../src/core/diary.ts";
import type { Answer } from "../src/core/interpret.ts";
import { memoryStore } from "./memory-store.ts";

export const spec = openExerciseSpecification();
export const NOW = new Date("2026-12-30T18:00:00Z");
export const ZONE = "Europe/Oslo";

const none = { value: "", unit: "" };
export const answer = (over: Partial<Answer> = {}): Answer => ({
  questions: [], date: "", time: "", sport: "", place: "", duration: none, body_mass: none, effort: "", notes: "",
  sensors: [], entries: [], aliases: [], ...over,
});
type AnswerEntry = Answer["entries"][number];
export const entry = (exercise: string, sets: Record<string, string>[], over: Partial<AnswerEntry> = {}): AnswerEntry => ({
  exercise, heard: "", tags: [], superset: "", effort: "", rest: none, notes: "",
  // "35 kg" is a value and a unit, "my/my_gym:blue" a level on another scale.
  sets: sets.map((set) => ({
    values: Object.entries(set).map(([field, text]) => {
      const [scale, level] = text.includes("/") ? text.split(":") as [string, string] : ["", text];
      const [value, unit = ""] = level.split(" ") as [string, string?];
      return { field, value, unit, scale };
    }),
  })),
  ...over,
});

/** A diary whose AI gives the listed answers in turn. */
export function setup(answers: unknown[] = [], over: Partial<Outside> = {}) {
  const prompts: { system: string; user: string }[] = [];
  const store = memoryStore();
  const diary = new Diary({
    store, spec, transcriber: null, recordings: recordingFiles(), now: () => NOW,
    model: { name: "fake", complete: async ({ system, user }) => (prompts.push({ system, user }), answers.shift()) },
    ...over,
  });
  return { diary, store, prompts };
}
export const say = (text: string) => [{ from: "user" as const, text }];

export const MY_PACK = `pack: my
version: "0.1"
scales:
  my_gym:
    levels: [green, blue, red, black]
    roughly: {scale: climbing/french_boulder, map: {green: ["4", "5"], blue: ["5+", "6A+"]}}
exercises:
  box_jump:
    description: Jump with both feet onto a box.
    fields: {reps: count, box_height: {dimension: length, show_as: cm}}
`;
