import type { Exercise } from "./types.ts";

/** Estimated share of body weight lifted, by exercise. An opinion, so it is kept here and not in the packs. */
const SHARES: Record<string, number> = {
  "core/pull_up": 1, "core/wide_pull_up": 1, "core/chin_up": 1, "core/dip": 1, "core/push_up": 0.65,
  "climbing/finger_hang": 1, "climbing/finger_pull_up": 1,
};

/** Packs from before the shares moved to analytics may still state one, and logs that pinned them keep it. */
export function shareOf(id: string, exercise: Exercise | undefined): number | undefined {
  const stated = (exercise as { bodyweight?: unknown } | undefined)?.bodyweight;
  return typeof stated === "number" ? stated : Object.hasOwn(SHARES, id) ? SHARES[id] : undefined;
}
