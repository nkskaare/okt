import { expect, test } from "vitest";
import { addAgain, asTag, keepEnds, restAfter, sinceLast, stampEnd } from "../src/core/sets.ts";
import type { Entry, PerformedSet, Session } from "../src/core/types.ts";
import { showRest } from "../web/show.ts";
import { spec } from "./helpers.ts";

const session = (...entries: Entry[]): Session => ({ id: "x", start: "2026-12-30", entries });
const squat = (...sets: PerformedSet[]) => ({ exercise: "core/back_squat", sets });
const pullUp = (...sets: PerformedSet[]) => ({ exercise: "core/pull_up", sets });
const at = (minute: number) => `2026-12-30T17:${minute}:00+01:00`;

test("a set logged on its own is stamped, several at once are not", () => {
  const before = session(squat({ reps: 5, end: at(10) }));
  expect(stampEnd(session(), session(squat({ reps: 5 })), at(10))).toEqual(before);
  expect(stampEnd(before, session(squat({ reps: 5, end: at(10) }, { reps: 5 })), at(12))).toEqual(session(squat({ reps: 5, end: at(10) }, { reps: 5, end: at(12) })));
  expect(stampEnd(before, session(squat({ reps: 5, end: at(10) }), { group: [pullUp({})] }), at(12)).entries![1]).toEqual({ group: [pullUp({ end: at(12) })] });
  for (const same of [
    session(squat({ reps: 4, end: at(10) })),
    session(squat({ reps: 5, end: at(10) }, { reps: 5 }, { reps: 5 })),
    session(squat({ reps: 5, end: at(10) }), { group: [pullUp({}), squat({})] }),
    session(),
  ]) expect(stampEnd(before, same, at(12))).toEqual(same);
});

test("ends follow their sets when others are corrected or removed", () => {
  const before = session(squat({ reps: 5, end: at(10) }, { reps: 4, end: at(12) }, { reps: 3, end: at(14) }), pullUp({ reps: 8, end: at(20) }));
  expect(keepEnds(before, session(squat({ reps: 5 }, { reps: 3, rest: 60 }), pullUp({ reps: 9 })))).toEqual(session(squat({ reps: 5, end: at(10) }, { reps: 3, rest: 60, end: at(14) }), pullUp({ reps: 9, end: at(20) })));
  expect(keepEnds(before, session(pullUp({ reps: 8 })))).toEqual(session(pullUp({ reps: 8, end: at(20) })));
  // It was another exercise, but the same set.
  expect(keepEnds(session(squat({ reps: 5, end: at(10) })), session(pullUp({ reps: 5 })))).toEqual(session(pullUp({ reps: 5, end: at(10) })));
});

test("rest is as logged, or worked out when it can be", () => {
  const sets: PerformedSet[] = [{ end: at(10) }, { end: at(13), duration: 60 }, { end: at(15), rest: 30 }, { end: at(20), duration: 600 }, { end: at(21) }];
  expect(sets.map((_, i) => restAfter(sets, i))).toEqual([120, undefined, 30, undefined, undefined]);
  // Without a duration, the time between two ends is more than the rest.
  const lifts: PerformedSet[] = [{ reps: 5, end: at(10) }, { reps: 5, end: at(13) }, { reps: 5 }];
  expect(lifts.map((_, i) => restAfter(lifts, i))).toEqual([undefined, undefined, undefined]);
  expect(lifts.map((_, i) => sinceLast(lifts, i))).toEqual([undefined, 180, undefined]);
  expect(restAfter([{ end: at(15) }, { end: at(16), duration: 90 }], 0)).toBeUndefined();
});

test("adding a set again notes when, unless several are added in a row", () => {
  const first = [{ reps: 5, load: 80, rest: 90, end: at(10) }];
  const second = addAgain(first, at(13));
  expect(second).toEqual([first[0], { reps: 5, load: 80, end: at(13) }]);
  const rushed = addAgain(second, "2026-12-30T17:13:04+01:00");
  expect(rushed[2]).toEqual({ reps: 5, load: 80 });
  // The next one is on time again.
  expect(addAgain(rushed, at(16))[3]).toEqual({ reps: 5, load: 80, end: at(16) });
  expect(addAgain([{ reps: 5 }], at(10))[1]).toEqual({ reps: 5, end: at(10) });
});

test("a tag is always written the same way", () => {
  expect(["Warm-up", "warm up", "WARMUP", "#Paused ", "slow  tempo"].map(asTag)).toEqual(["warmup", "warmup", "warmup", "paused", "slow tempo"]);
});

test("rest is only called rest when it is known", () => {
  const { dimensions } = spec;
  expect(showRest([{ reps: 5, end: at(10) }, { reps: 5, end: at(12) }, { reps: 5, end: at(15) }], dimensions)).toBe("sets 2:00–3:00 apart");
  expect(showRest([{ duration: 60, end: at(10) }, { duration: 60, end: at(13) }], dimensions)).toBe("rest 2:00");
  expect(showRest([{ reps: 5, rest: 90, end: at(10) }, { reps: 5, end: at(12) }, { reps: 5, end: at(15) }], dimensions)).toBe("rest 1:30 · sets 3:00 apart");
  expect(showRest([{ reps: 5 }, { reps: 5 }], dimensions)).toBe("");
});
