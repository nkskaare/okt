import { loadOf, packs, validate, vocabulary } from "open-exercise-specification";
import { parse } from "yaml";
import type { Specification } from "../core/ports.ts";
import { toYaml } from "../core/yaml.ts";

/**
 * Packs could once state a share of body weight, which the validator now rejects.
 * One of the user's own may still do so, and nothing could be saved without this.
 */
function withoutShares(yaml: string): string {
  if (!yaml.includes("bodyweight")) return yaml;
  const pack = parse(yaml) as { exercises?: Record<string, { bodyweight?: number }> };
  for (const exercise of Object.values(pack.exercises ?? {})) delete exercise.bodyweight;
  return toYaml(pack);
}

/** The spec's own validator, vocabulary and packs, at the commit pinned in package.json. */
export const openExerciseSpecification = (): Specification => ({
  dimensions: vocabulary.dimensions,
  packs: Object.values(packs),
  loadOf,
  validate: (yaml, packs) => validate({ file: yaml }, Object.fromEntries(packs.map((p, i) => [`pack ${i}`, withoutShares(p)]))).file!,
});
