import { loadOf, packs, validate, vocabulary } from "open-exercise-specification";
import type { Specification } from "../core/ports.ts";

/** The spec's own validator, vocabulary and packs, at the commit in package-lock.json. */
export const openExerciseSpecification = (): Specification => ({
  dimensions: vocabulary.dimensions,
  packs: Object.values(packs),
  loadOf,
  validate: (yaml, packs) => validate({ file: yaml }, Object.fromEntries(packs.map((p, i) => [`pack ${i}`, p]))).file!,
});
