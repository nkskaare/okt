import { z } from "zod";

// What Analytics shows. A view is one tab. It only chooses what to look at, so it
// may name a sport or an exercise that is no longer in the diary.

const id = z.string().min(1).max(100);
const name = z.string().max(200);

/** Days up to and including `to`, or today. */
export const Range = z.strictObject({ from: z.iso.date(), to: z.iso.date().optional() })
  .refine((r) => !r.to || r.from <= r.to, "ends before it starts");
export const Period = z.enum(["4w", "13w", "1y", "all"]);
export const Bucket = z.enum(["week", "month"]);

/** Whatever is not chosen is left out, and the app picks what there is most of. */
const Panel = z.discriminatedUnion("kind", [
  z.strictObject({ id, kind: z.literal("totals") }),
  z.strictObject({ id, kind: z.literal("over_time"), sum: z.enum(["sessions", "time", "distance", "load", "hard"]).optional(), together: z.boolean().optional() }),
  z.strictObject({ id, kind: z.literal("body"), measure: z.enum(["hard", "sets", "load"]).optional(), secondary: z.boolean().optional() }),
  z.strictObject({ id, kind: z.literal("usual") }),
  z.strictObject({ id, kind: z.literal("exercise"), exercise: name.optional(), metric: name.optional() }),
  z.strictObject({ id, kind: z.literal("pace") }),
  z.strictObject({ id, kind: z.literal("readings") }),
]);
const View = z.strictObject({
  id,
  name: z.string().trim().min(1).max(40),
  /** Empty for every sport, and for sessions without one. */
  sports: z.array(name).max(100),
  period: z.union([Period, Range]),
  /** Chosen from the length of the period if left out. */
  bucket: Bucket.optional(),
  panels: z.array(Panel).max(50),
});
export const Views = z.array(View).min(1).max(50);

export type Range = z.infer<typeof Range>;
export type Period = z.infer<typeof Period>;
export type Panel = z.infer<typeof Panel>;
export type View = z.infer<typeof View>;
/** One body part, or one exercise of those that train it. It is only looked at, and not stored. */
export const Focus = z.strictObject({ part: name.min(1), exercise: name.min(1).optional() });
export type Focus = z.infer<typeof Focus>;
/** The part of a view that decides what is calculated. */
export type Slice = Pick<View, "sports" | "period" | "bucket">;
