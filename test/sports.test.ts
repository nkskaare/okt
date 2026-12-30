import { expect, test } from "vitest";
import { sportId, sportName, suggestSports } from "../web/sports.ts";

const logged = ["running", "strength", "strength", "ultimate_frisbee"];

test("sports you do come first", () => {
  expect(suggestSports("", logged).matches).toEqual(["strength", "running", "ultimate_frisbee"]);
  expect(suggestSports("Strength", logged)).toEqual({ matches: ["running", "ultimate_frisbee"], meant: null, isNew: false });
  expect(suggestSports("ul", logged).matches).toEqual(["ultimate_frisbee"]);
  expect(suggestSports("fris", logged).matches).toEqual(["ultimate_frisbee"]);
  expect(suggestSports("cross", []).matches).toEqual(["x_country_skiing", "crossfit"]);
});

test("typos are pointed out, and any sport is allowed", () => {
  expect(suggestSports("runing", []).meant).toBe("running");
  expect(suggestSports("stregnth", []).meant).toBe("strength");
  expect(suggestSports("Cross country sking", []).meant).toBe("x_country_skiing");
  expect(suggestSports("ultimate frisbe", ["ultimate_frisbee"]).matches).toEqual(["ultimate_frisbee"]);
  expect(suggestSports("ultimat frisbee", logged).meant).toBe("ultimate_frisbee");
  expect(suggestSports("Wheelbarrow racing", logged)).toEqual({ matches: [], meant: null, isNew: true });
});

test("one spelling is stored", () => {
  expect(sportId("  Trail  Running ")).toBe("trail_running");
  expect(sportId("Cross-country skiing")).toBe("x_country_skiing");
  expect(sportId(sportName("x_country_skiing"))).toBe("x_country_skiing");
  expect(sportName(sportId("Fjellklatring på øya"))).toBe("Fjellklatring på øya");
});
