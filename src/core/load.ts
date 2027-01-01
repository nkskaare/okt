/** Estimated share of body weight lifted, by exercise. An opinion, so it is kept here and not in the packs. The spec's example has the same ones. */
const SHARES: Record<string, number> = {
  "core/pull_up": 1, "core/wide_pull_up": 1, "core/chin_up": 1, "core/dip": 1, "core/push_up": 0.65,
  "core/muscle_up": 1, "core/ring_pull_up": 1, "core/ring_muscle_up": 1, "core/ring_dip": 1, "core/ring_push_up": 0.65,
  "core/handstand_push_up": 1, "core/wall_handstand_push_up": 1,
  "climbing/finger_hang": 1, "climbing/finger_pull_up": 1,
};

export const shareOf = (id: string): number | undefined => (Object.hasOwn(SHARES, id) ? SHARES[id] : undefined);
