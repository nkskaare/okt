import type { Definitions } from "./definitions.ts";
import type { PerformedSet, Recording, Sensor, Session } from "./types.ts";
import { instantIn } from "./time.ts";

/** What a sensor's `file` says. */
export const recordingFile = ({ id, format }: Pick<Recording, "id" | "format">) => `recordings/${id}.${format}`;
export const recordingIdOf = (file: string) => file.replace(/^recordings\/|\.\w+$/g, "");

/** Add a recording to a session, or start one from it. What the session already says is kept. */
export function withRecording(recording: Recording, definitions: Definitions, timeZone: string, current?: Session): { session: Session; questions: string[] } {
  const file = recordingFile(recording);
  const recorded = Object.keys(recording.series).map((dimension): Sensor => ({
    dimension,
    ...(recording.source && { source: recording.source }),
    file,
    ...recording.summary[dimension],
  }));
  const exercise = current?.entries || (current?.sport && current.sport !== recording.sport) ? null : exerciseIn(recording, definitions);
  const elapsed = Math.round((recording.end.getTime() - recording.start.getTime()) / 1000);
  const others = (current?.sensors ?? []).filter((s) => s.file || !recorded.some((r) => r.dimension === s.dimension));
  const sensors = [...others, ...recorded];
  const session: Session = {
    ...(recording.sport && { sport: recording.sport }),
    ...(elapsed > 0 && { duration: elapsed }),
    ...(exercise?.id && { entries: [{ exercise: exercise.id, sets: [exercise.set] }] }),
    ...current,
    id: current?.id ?? "draft",
    start: current && current.start.length > 10 ? current.start : instantIn(recording.start, timeZone),
    ...(sensors.length && { sensors }),
  };
  return { session, questions: exercise?.question ? [exercise.question] : [] };
}

/** The one general exercise of the sport that has a distance, such as running/run. */
function exerciseIn({ sport, style, distance, moving, ascent }: Recording, definitions: Definitions) {
  const found = Object.entries(definitions.packs.find((p) => p.pack === sport)?.exercises ?? {})
    .filter(([, e]) => !e.family && "distance" in e.fields && "duration" in e.fields);
  if (found.length !== 1 || distance === undefined) return null;
  const [name, { fields }] = found[0]!;
  // Whole metres and seconds. The file keeps the rest.
  const set: PerformedSet = {};
  // The user's own packs may use the earlier name of the ascent.
  for (const [field, value] of Object.entries({ distance, duration: moving, ascent, elevation_gain: ascent })) {
    if (value !== undefined && field in fields) set[field] = Math.round(value);
  }
  if (style) return { id: null, set, question: `The watch calls this ${style.replaceAll("_", " ")}. Which exercise was it?` };
  return { id: `${sport}/${name}`, set, question: null };
}

/** Averages per interval, with the interval long enough for at most 24 rows if possible. */
export function intervalTable({ times, series }: Recording) {
  const last = times.at(-1) ?? 0;
  const minutes = [1, 5, 10, 15, 30].find((m) => last / 60 / m < 24) ?? 60;
  const dimensions = Object.keys(series);
  const rows: (string | number)[][] = [];
  for (let from = 0, i = 0; i < times.length; from += minutes) {
    const first = i;
    while (i < times.length && times[i]! < (from + minutes) * 60) i++;
    rows.push([from, ...dimensions.map((d) => {
      const samples = series[d]!.slice(first, i).filter((v) => v !== null);
      return samples.length ? Number((samples.reduce((a, b) => a + b, 0) / samples.length).toPrecision(3)) : "";
    })]);
  }
  return { minutes, dimensions, rows };
}
