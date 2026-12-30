import { readFileSync } from "node:fs";
import { gzipSync, zipSync } from "fflate";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { recordingFiles } from "../src/adapters/recording-files.ts";
import { createApp } from "../src/http.ts";
import { measure, metresBetween, toGpx } from "../src/core/track.ts";
import { answer, NOW, say, setup, spec, ZONE } from "./helpers.ts";

// Made with Garmin's own encoder: 10 min at 120 bpm, a 2 min pause, 10 min at 160 bpm.
const FIT = new Uint8Array(readFileSync(new URL("fixtures/run.fit", import.meta.url)));
const text = (s: string) => new TextEncoder().encode(s);
const GPX = text(`<?xml version="1.0"?><gpx xmlns:gpxtpx="x"><trk><type>cross_country_skiing</type><trkseg>
<trkpt lat="60" lon="10"><ele>400.5</ele><time>2026-12-29T09:00:00Z</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>130</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>
<trkpt lat="60" lon="10.1"><ele>410</ele><time>2026-12-29T09:01:30Z</time></trkpt></trkseg></trk></gpx>`);
const lap = (from: string, hr: number, max: number) => `<Lap StartTime="${from}"><TotalTimeSeconds>60</TotalTimeSeconds><DistanceMeters>200.4</DistanceMeters>
<AverageHeartRateBpm><Value>${hr}</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>${max}</Value></MaximumHeartRateBpm>
<Track><Trackpoint><Time>${from}</Time><HeartRateBpm><Value>${hr}</Value></HeartRateBpm><Extensions><ns3:TPX xmlns:ns3="x"><ns3:Watts>210</ns3:Watts></ns3:TPX></Extensions></Trackpoint></Track></Lap>`;
const TCX = text(`<TrainingCenterDatabase><Activities><Activity Sport="Running">${lap("2026-12-29T09:00:00Z", 130, 141)}${lap("2026-12-29T09:01:00Z", 150, 155)}</Activity></Activities></TrainingCenterDatabase>`);
const read = async (file: Uint8Array) => (await recordingFiles().read(file))?.recording;

test("FIT", async () => {
  const r = (await read(FIT))!;
  expect(r).toMatchObject({
    format: "fit", source: "garmin", sport: "running", moving: 1200, distance: 3600, ascent: 25,
    start: new Date("2026-12-29T16:30:00Z"), end: new Date("2026-12-29T16:52:00Z"), summary: { heart_rate: { average: 140, max: 160 } },
  });
  expect(Object.keys(r.series)).toEqual(["heart_rate", "power", "speed", "elevation"]);
  expect(r.times).toHaveLength(242);
  expect([r.times[1], r.series.heart_rate![1], r.series.speed!.at(-1), r.series.elevation![0]]).toEqual([5, 120, 3.5, 20]);
});

test("GPX and TCX", async () => {
  expect(await read(GPX)).toMatchObject({ format: "gpx", sport: "x_country_skiing", times: [0, 90], moving: 90, series: { heart_rate: [130, null], elevation: [400.5, 410] }, summary: {} });
  // Two laps have two averages, and neither is the average of the whole.
  expect(await read(TCX)).toMatchObject({ format: "tcx", sport: "running", distance: 400.8, moving: 120, series: { heart_rate: [130, 150], power: [210, 210] } });
  expect((await read(TCX))!.summary).toEqual({ heart_rate: { max: 155 } });
});

test("a phone's track", async () => {
  const at = Date.parse("2026-12-29T09:00:00Z");
  // A degree of latitude is about 111 km, so this is 11.1 m a second for a minute.
  const run = (from: number) => Array.from({ length: 61 }, (_, i) => ({ at: at + (from + i) * 1000, lat: 60 + (from + i) * 0.0001, lon: 10, ele: 5, speed: 11.1 }));
  const segments = [run(0), run(600)];
  expect(metresBetween({ lat: 60, lon: 10 }, { lat: 61, lon: 10 })).toBeCloseTo(111_195, 0);
  const measured = measure(segments);
  expect(measured.moving).toBe(120);
  expect(measured.distance).toBeCloseTo(1334.3, 0);
  // Standing still, with a position that wanders a metre or two.
  expect(measure([Array.from({ length: 600 }, (_, i) => ({ at: at + i * 1000, lat: 60 + (i % 3) * 0.00001, lon: 10 }))]).distance).toBe(0);

  const read = (await recordingFiles().read(text(toGpx(segments, "running"))))!.recording;
  expect(read).toMatchObject({ source: "phone", sport: "running", ...measured });
  expect(read.series.speed![0]).toBe(11.1);
});

test("packed, unknown and damaged files", async () => {
  expect((await recordingFiles().read(gzipSync(FIT)))!.file).toEqual(FIT);
  expect((await recordingFiles().read(zipSync({ "1_ACTIVITY.fit": FIT, "readme.txt": text("x") })))!.file).toEqual(FIT);
  await expect(read(zipSync({ "a.fit": FIT, "b.fit": FIT }))).rejects.toThrow(/several/);
  await expect(read(zipSync({ "a.txt": text("x") }))).rejects.toThrow(/no FIT/);
  await expect(read(FIT.slice(0, 40))).rejects.toThrow(/FIT file/);
  await expect(read(text("<gpx><trk></gpx>"))).rejects.toThrow(/damaged/);
  await expect(read(text("<gpx></gpx>"))).rejects.toThrow(/no recording/);
  expect(await read(text("hello"))).toBeUndefined();
  const { diary } = setup();
  await expect(diary.addRecording(text("hello"))).rejects.toThrow(/not a FIT/);
});

test("a file alone becomes a session, with only what the watch said", async () => {
  const { diary } = setup();
  const { id } = await diary.addRecording(FIT);
  const draft = await diary.draftFromRecording(id, ZONE);
  const file = `recordings/${id}.fit`;
  expect(draft).toMatchObject({ questions: [], problems: [] });
  expect(draft.session).toEqual({
    id: "draft", start: "2026-12-29T17:30:00+01:00", sport: "running", duration: 1320,
    entries: [{ exercise: "running/run", sets: [{ distance: 3600, duration: 1200, elevation_gain: 25 }] }],
    sensors: [
      { dimension: "heart_rate", source: "garmin", file, average: 140, max: 160 },
      { dimension: "power", source: "garmin", file }, { dimension: "speed", source: "garmin", file }, { dimension: "elevation", source: "garmin", file },
    ],
  });
  await diary.add(draft.session);
  await expect(diary.draftFromRecording(id, ZONE)).rejects.toThrow(/already saved/);
});

test("a file joins what was said, and the AI cannot remove it", async () => {
  const { diary } = setup([answer({ notes: "Good", sensors: [{ dimension: "heart_rate", average: "140", max: "", source: "" }, { dimension: "lactate", average: "4", max: "", source: "" }] })]);
  const { id } = await diary.addRecording(FIT);
  const current = { id: "draft", start: "2026-12-29", sport: "strength", sensors: [{ dimension: "heart_rate", average: 139 }], entries: [{ exercise: "core/pull_up", sets: [{ reps: 8 }] }] };
  const { session } = await diary.draftFromRecording(id, ZONE, current);
  expect(session).toMatchObject({ sport: "strength", start: "2026-12-29T17:30:00+01:00", entries: current.entries });
  expect(session.sensors!.filter((s) => s.dimension === "heart_rate")).toHaveLength(1);
  await expect(diary.draftFromRecording(id, ZONE, session)).rejects.toThrow(/already in the session/);
  await expect(diary.draftFromRecording(id, ZONE, { ...current, start: "2026-12-30" })).rejects.toThrow(/from 2026-12-29/);

  const after = await diary.interpret(say("felt good, lactate 4"), ZONE, session);
  expect(after.session.sensors).toEqual([...session.sensors!, { dimension: "lactate", average: 4 }]);
});

test("a special form of the sport is asked about, not assumed", async () => {
  const { recording, file } = (await recordingFiles().read(FIT))!;
  const { diary } = setup([], { recordings: { read: async () => ({ file, recording: { ...recording, style: "treadmill" } }) } });
  const draft = await diary.draftFromRecording((await diary.addRecording(FIT)).id, ZONE);
  expect(draft.session.entries).toBeUndefined();
  expect(draft.questions).toEqual(["The watch calls this treadmill. Which exercise was it?"]);
});

test("recordings go with their session, and unsaved ones after a day", async () => {
  let now = NOW;
  const { diary, store } = setup([], { now: () => now });
  const fit = (await diary.addRecording(FIT)).id;
  const saved = await diary.add((await diary.draftFromRecording(fit, ZONE)).session);
  const gpx = (await diary.addRecording(GPX)).id;
  const { session } = await diary.draftFromRecording(gpx, ZONE);

  now = new Date(NOW.getTime() + 25 * 3600 * 1000);
  await diary.addRecording(TCX);
  expect(await store.recording(gpx)).toBeNull();
  await expect(diary.add(session)).rejects.toThrow(/Add the watch file again/);
  await expect(diary.add({ id: "x", start: "2026-12-30", sensors: [{ dimension: "power", file: "/etc/passwd" }] })).rejects.toThrow(/not in the diary/);
  expect(await store.recording(fit)).not.toBeNull();
  await diary.delete(saved.id, saved.revision);
  expect(await store.recording(fit)).toBeNull();
});

test("single readings", async () => {
  const { diary } = setup();
  const hrv = { at: "2026-12-30T06:30:00+01:00", dimension: "heart_rate_variability", value: 62, source: "watch" };
  await diary.addMeasurements([hrv, { at: "2026-12-29T07:00:00+01:00", dimension: "mass", value: 154, unit: "lb" }]);
  // The same moment, written another way.
  await diary.addMeasurements([{ ...hrv, at: "2026-12-30T05:30:00Z", value: 64 }]);
  expect((await diary.measurements()).map((m) => m.measurement.value)).toEqual([64, 69.85322498]);
  await expect(diary.addMeasurements([{ ...hrv, at: "2026-12-30" }])).rejects.toThrow();
  await expect(diary.addMeasurements([{ ...hrv, dimension: "mood" }])).rejects.toThrow();
  await expect(diary.addMeasurements([{ ...hrv, unit: "kg" }])).rejects.toThrow(/not a unit/);
  expect(await diary.measurements()).toHaveLength(2);
  await diary.deleteMeasurement((await diary.measurements())[0]!.id);
  expect(await diary.measurements()).toHaveLength(1);
});

test("the export explains recordings and readings, and is still valid", async () => {
  const { diary } = setup();
  await diary.addMeasurements([{ at: "2026-12-30T06:30:00+01:00", dimension: "heart_rate_variability", value: 62 }]);
  await diary.add((await diary.draftFromRecording((await diary.addRecording(FIT)).id, ZONE)).session);
  const file = await diary.export();
  const blocks = [...file.matchAll(/^(`{3,})yaml\n([\s\S]*?)^\1$/gm)].map((m) => m[2]!);
  const logs = blocks.filter((b) => parse(b).sessions);
  expect(parse(logs[0]!).measurements).toHaveLength(1);
  const problems = spec.validate(logs[0]!, spec.packs);
  expect(problems).toEqual([]);
  expect(file).toContain("| From minute | heart_rate | power | speed | elevation |\n| --- | --- | --- | --- | --- |\n| 0 | 120 | 200 | 2.5 | 20 |");
  expect(file).toContain("\n| 11 |  |  |  |  |\n| 12 | 160 |");
  expect(file).toMatch(/`heart_rate_variability` \| ms/);
});

test("over HTTP", async () => {
  const app = createApp(setup().diary);
  const post = (path: string, body: BodyInit, type: string) => app.request(path, { method: "POST", body, headers: { "content-type": type } });
  expect((await post("/api/recordings", FIT, "text/plain")).status).toBe(415);
  const added = await post("/api/recordings", FIT, "application/octet-stream");
  expect(added.status).toBe(201);
  const { id } = await added.json() as { id: string };
  expect((await post(`/api/recordings/${id}/draft`, JSON.stringify({ timeZone: ZONE }), "application/json")).status).toBe(200);
  expect((await post("/api/recordings", FIT.slice(0, 40), "application/octet-stream")).status).toBe(422);
  const reading = { at: "2026-12-30T06:30:00+01:00", dimension: "heart_rate_variability", value: 62 };
  expect((await post("/api/measurements", JSON.stringify({ measurements: [reading] }), "application/json")).status).toBe(201);
  expect(await (await app.request("/api/measurements")).json()).toMatchObject([{ measurement: reading }]);
});
