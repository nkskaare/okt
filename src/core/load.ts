import type { Exercise } from "./types.ts";

/** Estimated share of body weight lifted, by exercise. An opinion, so it is kept here and not in the packs. The spec's example has the same ones. */
const SHARES: Record<string, number> = {
  "core/pull_up": 1, "core/wide_pull_up": 1, "core/chin_up": 1, "core/dip": 1, "core/push_up": 0.65,
  "core/muscle_up": 1, "core/ring_pull_up": 1, "core/ring_muscle_up": 1, "core/ring_dip": 1, "core/ring_push_up": 0.65,
  "core/handstand_push_up": 1, "core/wall_handstand_push_up": 1,
  "climbing/finger_hang": 1, "climbing/finger_pull_up": 1,
};

/** The user's own packs may still state one, from when packs could. */
export function shareOf(id: string, exercise: Exercise | undefined): number | undefined {
  const stated = (exercise as { bodyweight?: unknown } | undefined)?.bodyweight;
  return typeof stated === "number" ? stated : Object.hasOwn(SHARES, id) ? SHARES[id] : undefined;
}
