import { expect, test } from "vitest";
import { contrast, hardToRead, parseTheme, THEMES } from "../web/themes.ts";

test.each(Object.entries(THEMES))("%s is easy to read", (_name, colors) => {
  expect(hardToRead(colors)).toEqual([]);
  expect(parseTheme(JSON.stringify(colors))).toEqual(colors);
  // Borders of buttons and inputs.
  expect(contrast(colors.muted, colors.background)).toBeGreaterThan(3);
});

test("only complete themes are accepted", () => {
  expect(contrast("#000000", "#ffffff")).toBeCloseTo(21);
  expect(parseTheme("{}")).toBeNull();
  expect(parseTheme("nonsense")).toBeNull();
  expect(parseTheme(JSON.stringify({ ...THEMES.Dark, accent: "red;}" }))).toBeNull();
  expect(hardToRead({ ...THEMES.Light!, muted: "#cccccc" })).toEqual(["muted"]);
});
