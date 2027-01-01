import { MongoClient } from "mongodb";
import { afterAll, describe, expect, test } from "vitest";
import { MongoStore } from "../src/adapters/mongo-store.ts";
import type { DiaryStore } from "../src/core/ports.ts";
import { readPack } from "../src/core/packs.ts";
import { memoryStore } from "./memory-store.ts";

// Set MONGODB_TEST_URL to test the real thing too. Its database is dropped first.
const url = process.env.MONGODB_TEST_URL;
const closers: (() => Promise<unknown>)[] = [];
afterAll(async () => void (await Promise.all(closers.map((close) => close()))));

const stores: [string, () => Promise<DiaryStore>][] = [["memory", async () => memoryStore()]];
if (url) {
  stores.push(["mongodb", async () => {
    const client = await new MongoClient(url).connect();
    await client.db().dropDatabase();
    await client.close();
    const store = await MongoStore.connect(url);
    closers.push(store.close);
    return store;
  }]);
}

describe.each(stores)("%s", (_name, open) => {
  test("a pack or log that exists is never overwritten", async () => {
    const store = await open();
    const first = readPack('pack: my\nversion: "0.1"\nscales: {s: {levels: ["5.10a", "5.10b"], roughly: {scale: my/t, map: {"5.10a": ["1", "2"]}}}}');
    expect(await store.addPack(first)).toEqual(first);
    expect(await store.addPack({ ...first, hash: "other", yaml: "other" })).toEqual(first);
    expect(await store.packs()).toEqual([first]);

    const log = { id: "l", packs: ["my@0.1"], createdAt: new Date("2026-12-30T10:00:00Z") };
    await store.addLog(log);
    await store.addLog({ ...log, packs: ["my@0.2"] });
    expect(await store.logs()).toEqual([log]);
  });

  test("packs that are off", async () => {
    const store = await open();
    expect(await store.packsOff()).toEqual([]);
    await store.setPackOff("a", true);
    await store.setPackOff("b", true);
    await store.setPackOff("b", true);
    await store.setPackOff("a", false);
    expect(await store.packsOff()).toEqual(["b"]);
  });

  test("height", async () => {
    const store = await open();
    expect(await store.height()).toBeNull();
    await store.setHeight(1.8);
    await store.setHeight(1.82);
    expect(await store.height()).toBe(1.82);
    expect(await store.packsOff()).toEqual([]);
    await store.setHeight(null);
    expect(await store.height()).toBeNull();
  });

  test("icons for sports", async () => {
    const store = await open();
    expect(await store.sportIcons()).toEqual({});
    await store.setSportIcon("$a.b", "trophy");
    await store.setSportIcon("climbing", "mountain");
    await store.setSportIcon("climbing", "route");
    expect(await store.sportIcons()).toEqual({ "$a.b": "trophy", climbing: "route" });
    await store.setSportIcon("$a.b", null);
    expect(await store.sportIcons()).toEqual({ climbing: "route" });
  });

  test("views", async () => {
    const store = await open();
    expect(await store.views()).toBeNull();
    const view = { id: "a", name: "Skiing", sports: ["alpine_skiing"], period: { from: "2026-11-01" }, panels: [{ id: "b", kind: "body" as const, measure: "load" as const }] };
    await store.setViews([{ ...view, name: "Other" }, view]);
    await store.setViews([view]);
    expect(await store.views()).toEqual([view]);
    expect(await store.height()).toBeNull();
  });

  test("sessions", async () => {
    const store = await open();
    const session = { id: "a", start: "2026-12-29", entries: [{ exercise: "x/y", sets: [{ grade: { scale: "x/s", level: "5.10a" } }] }] };
    const a = (await store.addSession("l", session))!;
    expect(a).toMatchObject({ logId: "l", revision: 1, session });
    expect(await store.addSession("l", session)).toBeNull();
    expect(await store.addSession("other", session)).not.toBeNull();

    // 23:30 in New York is after 01:00 the next day in Oslo.
    await store.addSession("l", { id: "oslo", start: "2026-12-31T01:00:00+01:00" });
    await store.addSession("l", { id: "new york", start: "2026-12-30T23:30:00-05:00" });
    expect((await store.sessions(2)).map((s) => s.session.id)).toEqual(["new york", "oslo"]);
    expect(await store.sessions()).toHaveLength(4);

    const b = (await store.replaceSession(a.id, 1, { ...session, notes: "changed" }))!;
    expect(b).toMatchObject({ id: a.id, revision: 2, session: { notes: "changed" } });
    expect(await store.replaceSession(a.id, 1, session)).toBeNull();
    expect(await store.session(a.id)).toEqual(b);
    expect(await store.deleteSession(a.id, 1)).toBe(false);
    expect(await store.deleteSession(a.id, 2)).toBe(true);
    expect(await store.session(a.id)).toBeNull();
    expect(await store.session("nonsense")).toBeNull();
  });

  test("plans, with every version", async () => {
    const store = await open();
    const plan = { plan: "winter", version: "0.1" as const, packs: ["core@0.1"], description: "$at", sessions: [{ id: "a", days: [1, 3] }] };
    const [first, second, third] = ["2026-12-28T10:00:00.000Z", "2026-12-29T10:00:00.000Z", "2026-12-30T10:00:00.000Z"] as const;
    const one = { revision: 1, at: first, plan };
    expect(await store.addPlan(plan, first)).toEqual({ ...one, versions: [] });
    expect(await store.addPlan({ ...plan, start: "2026-12-28" }, second)).toBeNull();
    const two = { revision: 2, at: second, message: "$at", plan: { ...plan, start: "2026-12-28" } };
    expect(await store.replacePlan(1, two.plan, second, "$at")).toEqual({ ...two, versions: [one] });
    expect(await store.replacePlan(1, plan, third)).toBeNull();
    // What is gone from the plan is gone, and nothing in it is read as a command.
    expect(await store.replacePlan(2, plan, third)).toEqual({ revision: 3, at: third, plan, versions: [one, two] });
    await store.addPlan({ ...plan, plan: "autumn" }, first);
    expect((await store.plans()).map((p) => [p.plan.plan, p.versions.length])).toEqual([["autumn", 0], ["winter", 2]]);
    expect(await store.deletePlan("winter", 1)).toBe(false);
    expect(await store.deletePlan("winter", 3)).toBe(true);
    expect(await store.plans()).toHaveLength(1);
  });

  test("aliases that sound the same are one", async () => {
    const store = await open();
    await store.putAlias({ name: "quad machine", exercise: "core/leg_press" });
    await store.putAlias({ name: "Quad-Machine", exercise: "core/leg_extension" });
    expect(await store.aliases()).toEqual([{ name: "Quad-Machine", exercise: "core/leg_extension" }]);
    await store.deleteAlias("quad machine");
    expect(await store.aliases()).toEqual([]);
  });

  test("recordings", async () => {
    const store = await open();
    const at = (day: number) => new Date(Date.UTC(2026, 11, day));
    const recording = (id: string) => ({ id, format: "fit", sport: "running", start: at(1), end: at(2), summary: { power: { max: 3 } }, times: [0, 1], series: { power: [null, 2.5] } });
    for (const id of ["old", "used", "listed", "new"]) await store.addRecording(recording(id), new Uint8Array([1, 2]), at(id === "old" || id === "used" ? 1 : 5));
    await store.addRecording({ ...recording("old"), sport: "other" }, new Uint8Array([3]), at(9));
    expect(await store.recording("old")).toEqual(recording("old"));

    const session = (await store.addSession("l", { id: "s", start: "2026-12-01", sensors: [{ dimension: "power", file: "recordings/used.fit" }] }))!;
    expect(await store.sessionWithFile("recordings/used.fit")).toEqual(session);
    expect(await store.sessionWithFile("recordings/old.fit")).toBeNull();
    await store.deleteUnusedRecordings(["listed", "used"], at(3));
    const left = await Promise.all(["old", "used", "listed", "new"].map(async (id) => (await store.recording(id)) !== null));
    expect(left).toEqual([false, true, false, true]);
  });

  test("measurements", async () => {
    const store = await open();
    const m = (id: string, at: string, value: number) => ({ id, logId: "l", measurement: { at, dimension: "mass", value } });
    await store.putMeasurement(m("a", "2026-12-30T01:00:00+01:00", 70));
    await store.putMeasurement(m("b", "2026-12-29T23:30:00-05:00", 71));
    await store.putMeasurement({ ...m("a", "2026-12-30T00:00:00Z", 72), logId: "other" });
    expect(await store.measurements()).toEqual([m("b", "2026-12-29T23:30:00-05:00", 71), m("a", "2026-12-30T00:00:00Z", 72)]);
    expect(await store.measurements(1)).toHaveLength(1);
    await store.deleteMeasurement("b");
    expect(await store.measurements()).toHaveLength(1);
  });
});
