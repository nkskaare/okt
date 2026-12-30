/** Where a device was. `at` is milliseconds since 1970. */
export interface Point {
  at: number;
  lat: number;
  lon: number;
  ele?: number;
  /** m/s, from the device */
  speed?: number;
}

const EARTH = 6_371_008.8;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Metres in a straight line over the ground. */
export function metresBetween(a: Pick<Point, "lat" | "lon">, b: Pick<Point, "lat" | "lon">): number {
  const h = Math.sin(radians(b.lat - a.lat) / 2) ** 2
    + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(radians(b.lon - a.lon) / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.sqrt(h));
}

/** Smaller moves are ignored, or standing still would add up to a walk. */
const JITTER = 5;

/** Length and seconds of a track. What happened between two segments is unknown, so it is not counted. */
export function measure(segments: Point[][]): { distance: number; moving: number } {
  let distance = 0;
  let moving = 0;
  for (const points of segments) {
    if (!points.length) continue;
    let from = points[0]!;
    for (const point of points) {
      const step = metresBetween(from, point);
      if (step < JITTER) continue;
      distance += step;
      from = point;
    }
    moving += (points.at(-1)!.at - points[0]!.at) / 1000;
  }
  return { distance, moving };
}

/** A phone's own recording, in the same format as any other device's. */
export function toGpx(segments: Point[][], sport?: string): string {
  const point = ({ at, lat, lon, ele, speed }: Point) => `<trkpt lat="${lat}" lon="${lon}">${ele === undefined ? "" : `<ele>${ele}</ele>`}<time>${new Date(at).toISOString()}</time>${
    speed === undefined ? "" : `<extensions><gpxtpx:TrackPointExtension><gpxtpx:speed>${speed}</gpxtpx:speed></gpxtpx:TrackPointExtension></extensions>`}</trkpt>`;
  const type = sport ? `<type>${sport.replace(/[<>&]/g, "")}</type>` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="okt-phone" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v2"><trk>${type}
${segments.map((s) => `<trkseg>\n${s.map(point).join("\n")}\n</trkseg>`).join("\n")}
</trk></gpx>
`;
}
