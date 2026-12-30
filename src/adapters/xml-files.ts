import { XMLParser } from "fast-xml-parser";
import { UnreadableFile, type RecordingReader } from "../core/ports.ts";
import { columns, known, sportOf, type Sample } from "./samples.ts";

const parser = new XMLParser({
  removeNSPrefix: true, ignoreAttributes: false, attributeNamePrefix: "@", processEntities: false, parseTagValue: false,
  isArray: (name) => ["trk", "trkseg", "trkpt", "Activity", "Lap", "Track", "Trackpoint"].includes(name),
});
const number = (value: unknown) => (value === undefined || value === "" ? undefined : Number(value));

/** GPX and TCX. Neither says what to call a treadmill, and GPX has no totals. */
export const xmlFiles = (): RecordingReader => ({
  async read(file) {
    const head = new TextDecoder().decode(file.subarray(0, 2000));
    if (!/<(\w+:)?(gpx|TrainingCenterDatabase)\b/.test(head)) return null;
    let xml;
    try {
      xml = parser.parse(new TextDecoder().decode(file), true);
    } catch {
      throw new UnreadableFile("This file is damaged.");
    }
    const recording = xml.gpx ? readGpx(xml.gpx) : readTcx(xml.TrainingCenterDatabase);
    if (!recording) throw new UnreadableFile("This file has no recording with times in it.");
    return { file, recording };
  },
});

function readGpx(gpx: any) {
  const tracks: any[] = gpx?.trk ?? [];
  const samples = columns(tracks.flatMap((t) => t.trkseg ?? []).flatMap((s: any) => s.trkpt ?? []).map((p: any): Sample => {
    const extra = p.extensions ?? {};
    return {
      at: new Date(p.time),
      ...known({ elevation: number(p.ele), heart_rate: number(extra.TrackPointExtension?.hr ?? extra.hr), power: number(extra.power ?? extra.PowerInWatts), speed: number(extra.TrackPointExtension?.speed) }),
    };
  }));
  return samples && { format: "gpx", ...known({ sport: tracks.length === 1 ? sportOf(tracks[0].type) : undefined }), summary: {}, ...samples };
}

function readTcx(tcx: any) {
  const activities: any[] = tcx?.Activities?.Activity ?? [];
  if (activities.length !== 1) return null;
  const [activity] = activities;
  const laps: any[] = activity.Lap ?? [];
  const samples = columns(laps.flatMap((l) => l.Track ?? []).flatMap((t: any) => t.Trackpoint ?? []).map((p: any): Sample => ({
    at: new Date(p.Time),
    ...known({ elevation: number(p.AltitudeMeters), heart_rate: number(p.HeartRateBpm?.Value), power: number(p.Extensions?.TPX?.Watts), speed: number(p.Extensions?.TPX?.Speed) }),
  })));
  if (!samples) return null;
  const each = (read: (lap: any) => unknown) => laps.map((l) => number(read(l))).filter((n) => n !== undefined);
  const total = (values: number[]) => (values.length === laps.length ? values.reduce((a, b) => a + b, 0) || undefined : undefined);
  const averages = each((l) => l.AverageHeartRateBpm?.Value);
  const highest = each((l) => l.MaximumHeartRateBpm?.Value);
  // The device gives an average per lap, so there is only one for the whole if there is one lap.
  const pulse = known({ average: laps.length === 1 ? averages[0] : undefined, max: highest.length === laps.length ? Math.max(...highest) : undefined });
  return {
    format: "tcx",
    ...known({ sport: sportOf(activity["@Sport"]), distance: total(each((l) => l.DistanceMeters)), moving: total(each((l) => l.TotalTimeSeconds)) }),
    summary: Object.keys(pulse).length ? { heart_rate: pulse } : {},
    ...samples,
  };
}
