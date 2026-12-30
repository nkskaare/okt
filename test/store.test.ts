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

  test("aliases that sound the same are one", async () => {
    const store = await open();
    await store.putAlias({ name: "quad machine", exercise: "core/leg_press" });
    await store.putAlias({ name: "Quad-Machine", exercise: "core/leg_extension" });
    expect(await store.aliases()).toEqual([{ name: "Quad-Machine", exercise: "core/leg_extension" }]);
    await store.deleteAlias("quad machine");
    expect(await store.aliases()).toEqual([]);
  });
});
