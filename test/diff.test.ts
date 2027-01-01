import { expect, test } from "vitest";
import { diffLines } from "../src/core/diff.ts";

const show = (before: string, after: string, around?: number) => diffLines(before, after, around).map((l) => (l.kind ? l.kind + l.text : "…"));

test("a diff shows what changed, with a few lines around", () => {
  expect(show("a\nb\nc\nd\ne\nf\n", "a\nb\nc\nd\nE\nf\ng\n", 1)).toEqual(["…", " d", "-e", "+E", " f", "+g"]);
  expect(show("a\nb\nc\nd\ne", "b\nc\nd", 1)).toEqual(["-a", " b", "…", " d", "-e"]);
  expect(show("a\nb", "a\nb")).toEqual(["…"]);
});
