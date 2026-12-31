import { expect, test } from "vitest";
import { parse } from "yaml";
import { validate } from "open-exercise-specification";
import { Conflict, Invalid } from "../src/core/diary.ts";
import { createApp } from "../src/http.ts";
import { readPack } from "../src/core/packs.ts";
import { answer, MY_PACK, say, setup, spec, ZONE } from "./helpers.ts";

const pullUps = (over = {}) => ({ id: "draft", start: "2026-12-30", sport: "strength", entries: [{ exercise: "core/pull_up", sets: [{ reps: 8 }] }], ...over });

test("sessions get an ID, and two on one day differ", async () => {
  const { diary } = setup();
  expect((await diary.add(pullUps())).session.id).toBe("2026-12-30-strength");
  expect((await diary.add(pullUps())).session.id).toBe("2026-12-30-strength-2");
  expect((await diary.add(pullUps({ sport: undefined }))).session.id).toBe("2026-12-30-session");
});

test("body weight said with a session is kept as a reading", async () => {
  const { diary, store } = setup();
  const start = "2026-12-30T17:30:00+01:00";
  await expect(diary.add(pullUps(), [], 75)).rejects.toThrow(/time of day/);
  await expect(diary.add(pullUps({ start }), [], -1)).rejects.toThrow(Invalid);
  expect(await store.sessions()).toEqual([]);
  const stored = await diary.add(pullUps({ start }), [], 75);
  await diary.replace(stored.id, 1, stored.session, [], 76);
  expect((await store.measurements()).map((m) => m.measurement)).toEqual([{ at: start, dimension: "body_mass", value: 76 }]);
  expect((await diary.analytics({ sports: [], period: "4w" }, ZONE)).totals.load).toBe(76 * 8);
});

test("nothing invalid is stored", async () => {
  const { diary, store } = setup();
  await expect(diary.add(pullUps({ entries: [{ exercise: "core/pull_up", sets: [{ load: 5 }] }] }))).rejects.toThrow(/entries\.0\.sets\.0\.load.*no field/);
  await expect(diary.add(pullUps(), [{ name: "x", exercise: "core/nope" }])).rejects.toThrow(Invalid);
  expect(await store.sessions()).toEqual([]);
  expect(await store.logs()).toEqual([]);
});

test("a new pack version starts a new log and leaves the old one alone", async () => {
  const { diary, store } = setup();
  await diary.addPack(MY_PACK);
  const old = await diary.add(pullUps({ entries: [{ exercise: "my/box_jump", sets: [{ reps: 5 }] }] }));
  const before = await store.logs();
  expect(before[0]!.packs[0]).toBe("my@0.1");
  expect(before[0]!.packs.at(-1)).toBe("core@0.1");

  await diary.addPack(MY_PACK.replace('"0.1"', '"0.2"').replace("reps: count,", "reps: count, laps: count,"));
  const withLaps = [{ exercise: "my/box_jump", sets: [{ laps: 1 }] }];
  const added = await diary.add(pullUps({ entries: withLaps }));
  expect(added.logId).not.toBe(old.logId);
  expect((await store.logs())[0]).toEqual(before[0]);

  // The old session is still read with 0.1, which has no laps.
  await expect(diary.replace(old.id, 1, { ...old.session, entries: withLaps })).rejects.toThrow(/no field/);
  const changed = await diary.replace(old.id, 1, { ...old.session, id: "other", notes: "Tired" });
  expect(changed).toMatchObject({ logId: old.logId, revision: 2, session: { id: old.session.id, notes: "Tired" } });
  await expect(diary.replace(old.id, 1, old.session)).rejects.toThrow(Conflict);
});

test("a published pack cannot change", async () => {
  const { diary } = setup();
  expect(await diary.addPack(MY_PACK)).toBe("my@0.1");
  expect(await diary.addPack(`# only a comment\n${MY_PACK}`)).toBe("my@0.1");
  await expect(diary.addPack(MY_PACK.replace("onto a box", "over a box"))).rejects.toThrow(/already here/);
  await expect(diary.addPack(MY_PACK.replace('"0.1"', '"0.2"').replace("reps: count, ", ""))).rejects.toThrow(/removed since 0.1/);
  await expect(diary.addPack(spec.packs.find((p) => /^pack: core$/m.test(p))!.replace(/^version: .*$/m, 'version: "0.2"'))).rejects.toThrow(/comes with the specification/);
});

test("from 1.0, changing the spec's file cannot change what was pinned", async () => {
  const stable = { ...spec, packs: spec.packs.map((p) => p.replace('version: "0.1"', 'version: "1.0"')) };
  const { diary, store } = setup([], { spec: stable });
  const stored = await diary.add(pullUps());
  const edited = { ...stable, packs: stable.packs.map((p) => p.replace("until the chin passes it", "a little").replace("reps: count, added_load: mass", "added_load: mass")) };
  const later = setup([], { store, spec: edited }).diary;
  expect((await later.overview()).changedPacks).toEqual(["core@1.0"]);
  expect(await later.export()).toContain("until the chin passes it");
  await later.replace(stored.id, 1, stored.session);
  expect((await later.add(pullUps())).logId).toBe(stored.logId);
});

test("before 1.0, the diary follows the spec", async () => {
  const { diary, store } = setup();
  const old = (pack: string, exercises: string) => readPack(`pack: ${pack}\nversion: "0.1"\nexercises:\n${exercises}`);
  await store.addPack(old("core", "  pull_up:\n    bodyweight: 0.9\n    fields: {reps: count, added_load: mass}\n"));
  await store.addPack(old("running", "  run:\n    fields: {distance: distance, elevation_gain: elevation}\n"));
  // The user's own packs never change, not even one that states a share.
  await store.addPack(old("my", "  hill:\n    bodyweight: 0.5\n    fields: {reps: count, elevation_gain: elevation}\n"));
  await store.addLog({ id: "old", packs: ["my@0.1", "running@0.1", "core@0.1"], createdAt: new Date("2026-12-01T00:00:00Z") });
  const sets = [{ distance: 5000, elevation_gain: 20 }];
  const run = (await store.addSession("old", { id: "r", start: "2026-12-30", entries: [{ group: [{ exercise: "running/run", sets }, { exercise: "my/hill", sets: [{ reps: 2, elevation_gain: 20 }] }] }] }))!;
  const gone = (await store.addSession("old", { id: "gone", start: "2026-12-29", entries: [{ exercise: "running/run", sets: [{ laps: 3 }] }] }))!;

  expect((await diary.overview()).changedPacks).toEqual([]);
  const now = [{ group: [{ exercise: "running/run", sets: [{ distance: 5000, ascent: 20 }] }, { exercise: "my/hill", sets: [{ reps: 2, elevation_gain: 20 }] }] }];
  expect((await diary.sessions(1))[0]!.session.entries).toEqual(now);
  const { stored } = await diary.session(run.id);
  expect(stored.session.entries).toEqual(now);
  expect((await store.session(run.id))!.session).toEqual(run.session);
  expect((await diary.replace(run.id, 1, stored.session)).logId).toBe("old");
  expect((await store.session(run.id))!.session.entries).toEqual(now);
  expect(await diary.misfits()).toEqual([expect.stringMatching(/^gone\..*laps/)]);
  await store.deleteSession(gone.id, 1);
  expect(await diary.misfits()).toEqual([]);

  // Exercises that are new in the same version, and a pack that is new.
  await diary.add({ id: "a", start: "2026-12-30T10:00:00+01:00", entries: [{ exercise: "core/ring_dip", sets: [{ reps: 2 }] }] }, [], 80);
  await diary.add({ id: "b", start: "2026-12-30", sport: "swimming", entries: [{ exercise: "swimming/freestyle", sets: [{ distance: 100, duration: 95, rest: 20 }] }] });
  expect((await diary.analytics({ sports: ["swimming"], period: "4w" }, ZONE)).totals.distance).toBe(100);
  expect((await diary.analytics({ sports: [], period: "4w" }, ZONE)).totals.load).toBe(2 * 80 + 2 * 80 * 0.5);
});

test("the export is valid and complete on its own", async () => {
  const { diary } = setup();
  await diary.addPack(MY_PACK);
  await diary.add(pullUps({ start: "2026-12-30T18:00+01:00", notes: "```\nyes: 27:30 # not a comment" }), [{ name: "no", exercise: "core/pull_up" }]);
  await diary.add(pullUps({ start: "2026-12-29", sport: "climbing", duration: 5400, effort: 4, entries: [
    { exercise: "climbing/finger_pull_up", tags: ["warmup"], sets: [{ reps: 5, edge_depth: 0.02 }, {}] },
    { group: [{ exercise: "climbing/boulder", sets: [{ grade: { scale: "my/my_gym", level: "blue" } }] }] },
  ] }));
  await diary.addPack(MY_PACK.replace('"0.1"', '"0.2"'));
  await diary.add(pullUps({ start: "2026-12-31" }));

  const text = await diary.export();
  const blocks = [...text.matchAll(/^(`{3,})yaml\n([\s\S]*?)^\1$/gm)].map((m) => m[2]!);
  const packs = blocks.filter((b) => b.startsWith("pack:"));
  const logs = blocks.filter((b) => !b.startsWith("pack:"));
  expect(logs).toHaveLength(2);
  expect(logs.map((l) => parse(l).sessions.map((s: { start: string }) => s.start))).toEqual([["2026-12-29", "2026-12-30T18:00+01:00"], ["2026-12-31"]]);

  // Only the packs in the file, so a missing definition would show. Pins of packs nothing uses are not included.
  const problems = Object.values(validate({ a: logs[0]!, b: logs[1]!, ...Object.fromEntries(packs.map((p, i) => [`p${i}`, p])) })).flat();
  expect(problems.filter((p) => p.code !== "unknown_pack")).toEqual([]);
  expect(packs.map((p) => parse(p).pack).sort()).toEqual(["climbing", "core", "my"]);
  expect(text).toContain("| `time` | s | yes |");
  expect(text).not.toContain("back_squat");
  expect(text).toMatchSnapshot();
});

test("an empty diary can be exported", async () => {
  expect(await setup().diary.export()).toContain("Nothing has been logged yet.");
});

test("HTTP: what Analytics shows", async () => {
  const { diary } = setup();
  const app = createApp(diary);
  await diary.add(pullUps({ start: "2026-12-20", sport: "strength" }));
  await diary.add(pullUps({ start: "2026-12-21", sport: "climbing" }));
  const ask = (query: string) => app.request(`/api/analytics?timeZone=${ZONE}&${query}`);
  const sports = async (query: string) => ((await (await ask(query)).json()) as { sports: { sport: string }[] }).sports.map((s) => s.sport);
  expect(await sports("period=4w")).toEqual(["climbing", "strength"]);
  expect(await sports("period=4w&sport=strength&sport=yoga")).toEqual(["strength"]);
  expect(await sports("from=2026-12-21&to=2026-12-22&bucket=month")).toEqual(["climbing"]);
  for (const bad of ["", "period=5w", "from=2026-12-22&to=2026-12-21", "from=yesterday", "period=4w&bucket=day"]) expect((await ask(bad)).status).toBe(400);

  const put = (views: unknown) => app.request("/api/views", { method: "PUT", body: JSON.stringify({ views }), headers: { "content-type": "application/json" } });
  const view = { id: "a", name: "Gym", sports: ["strength"], period: "1y", panels: [{ id: "b", kind: "exercise", exercise: "core/pull_up" }] };
  expect((await diary.overview()).views).toBeNull();
  expect((await put([view])).status).toBe(204);
  for (const bad of [[], [{ ...view, name: " " }], [{ ...view, panels: [{ id: "b", kind: "pie" }] }]]) expect((await put(bad)).status).toBe(400);
  expect((await diary.overview()).views).toEqual([view]);
});

test("HTTP", async () => {
  const { diary } = setup();
  const app = createApp(diary);
  const send = (method: string, path: string, body: unknown, type = "application/json") =>
    app.request(path, { method, body: JSON.stringify(body), headers: { "content-type": type } });

  const created = await send("POST", "/api/sessions", { session: pullUps() });
  expect(created.status).toBe(201);
  const { id } = await created.json() as { id: string };
  expect((await send("POST", "/api/sessions", { session: pullUps() }, "text/plain")).status).toBe(415);
  expect((await send("POST", "/api/sessions", { session: pullUps({ effort: 6 }) })).status).toBe(422);
  expect((await send("POST", "/api/sessions", { session: 5 })).status).toBe(400);
  expect((await send("POST", "/api/interpret", { said: [{ from: "user", text: "x" }], timeZone: "Mars" })).status).toBe(400);
  expect((await send("PUT", `/api/sessions/${id}`, { session: pullUps({ effort: 5 }), revision: 1 })).status).toBe(200);
  expect((await app.request(`/api/sessions/${id}?revision=1`, { method: "DELETE" })).status).toBe(409);
  expect((await app.request(`/api/sessions/${id}?revision=2`, { method: "DELETE" })).status).toBe(204);
  expect((await app.request("/api/transcribe", { method: "POST", body: "x", headers: { "content-type": "audio/webm" } })).status).toBe(501);
  expect((await app.request("/api/export")).headers.get("content-disposition")).toContain(".md");

  const locked = createApp(diary, { password: "secret" });
  expect((await locked.request("/api/sessions")).status).toBe(401);
  expect((await locked.request("/api/health")).status).toBe(200);
  expect((await locked.request("/api/sessions", { headers: { authorization: `Basic ${btoa("okt:secret")}` } })).status).toBe(200);
});

test("speech to text is told your own exercise names", async () => {
  let hint: string | undefined;
  const { diary } = setup([], { transcriber: { name: "test", check: async () => {}, transcribe: async (_audio, _type, words) => { hint = words; return "ok"; } } });
  await diary.add({ id: "draft", start: "2026-12-30", entries: [{ exercise: "core/leg_extension", sets: [{ reps: 10 }] }] }, [{ name: "beinspark", exercise: "core/leg_extension" }]);
  await diary.transcribe(new Uint8Array(1), "audio/webm");
  expect(hint).toBe("beinspark, RPE");
});

const ROWING = `pack: rowing
version: "0.1"
exercises:
  erg:
    description: Rowing on a machine.
    fields: {distance: distance, duration: time}
`;

test("packs can be added and turned off for new sessions", async () => {
  const { diary, store } = setup();
  await expect(diary.addPack("version: \"0.1\"\npacks: [core@0.1]\nsessions: []")).rejects.toThrow(/not a pack/);
  await expect(diary.addPack("hello")).rejects.toThrow(Invalid);
  expect(await diary.addPack(ROWING)).toBe("rowing@0.1");
  const row = pullUps({ sport: "rowing", entries: [{ exercise: "rowing/erg", sets: [{ distance: 2000 }] }] });
  const stored = await diary.add(row);

  await diary.usePack("rowing", false);
  expect((await diary.overview()).pins).not.toContain("rowing@0.1");
  await expect(diary.add(row)).rejects.toThrow(Invalid);
  // What is logged is still read, corrected and exported with it.
  await diary.replace(stored.id, 1, { ...stored.session, notes: "Hard" });
  expect(await diary.export()).toContain("Rowing on a machine.");

  await diary.usePack("rowing", true);
  expect((await diary.add(row)).logId).toBe(stored.logId);
  await diary.usePack("rowing", false);
  await diary.addPack(ROWING);
  expect(await store.packsOff()).toEqual([]);
  await expect(diary.usePack("nope", false)).rejects.toThrow(/no such pack/);
});

test("a pack that another one builds on stays", async () => {
  const { diary } = setup();
  await diary.addPack(MY_PACK);
  for (const name of ["climbing", "football"]) await diary.usePack(name, false);
  // my/my_gym is compared with climbing's grades.
  expect((await diary.overview()).pins).toContain("climbing@0.1");
  expect((await diary.overview()).pins).not.toContain("football@0.1");
  await diary.usePack("my", false);
  expect((await diary.overview()).pins).not.toContain("climbing@0.1");
});

test("the AI only sees packs in use", async () => {
  const { diary, prompts } = setup([answer(), answer()]);
  await diary.interpret(say("hello"), ZONE);
  await diary.usePack("football", false);
  await diary.interpret(say("hello"), ZONE);
  expect(prompts.map((p) => p.system.includes("football/match"))).toEqual([true, false]);
});

test("height is a setting and weight is the latest reading", async () => {
  const { diary } = setup();
  expect(await diary.overview()).toMatchObject({ height: null, bodyMass: null });
  expect(await diary.export()).not.toContain("cm tall");
  await diary.setHeight(1.82);
  await expect(diary.setHeight(182)).rejects.toThrow(Invalid);
  await diary.addMeasurements([
    { at: "2026-12-30T08:00:00+01:00", dimension: "body_mass", value: 82 },
    { at: "2026-12-01T08:00:00+01:00", dimension: "body_mass", value: 84 },
    { at: "2026-12-30T09:00:00+01:00", dimension: "heart_rate", value: 50 },
  ]);
  expect(await diary.overview()).toMatchObject({ height: 1.82, bodyMass: { value: 82 } });
  expect(await diary.export()).toContain("- The person is 182 cm tall.");
});
