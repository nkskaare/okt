import FitParser from "fit-file-parser";
import { UnreadableFile, type RecordingReader } from "../core/ports.ts";
import { columns, known, sportOf } from "./samples.ts";

/** Sub-sports that say nothing the sport does not. */
const PLAIN = new Set(["generic", "street", "road", "trail", "track", "all"]);

/** FIT, from Garmin, Wahoo, Polar, Coros, Suunto and others. */
export const fitFiles = (): RecordingReader => ({
  async read(file) {
    if (new TextDecoder("latin1").decode(file.subarray(8, 12)) !== ".FIT") return null;
    const data = await new FitParser({ force: true, mode: "list", speedUnit: "m/s", lengthUnit: "m" })
      .parseAsync(new Uint8Array(file).buffer)
      .catch(() => { throw new UnreadableFile("This FIT file is damaged."); });
    const samples = columns((data.records ?? []).map((r) => ({
      at: new Date(r.timestamp ?? NaN),
      ...known({ heart_rate: r.heart_rate, power: r.power, speed: r.enhanced_speed ?? r.speed, elevation: r.enhanced_altitude ?? r.altitude }),
    })));
    if (!samples) throw new UnreadableFile("This FIT file has no activity in it.");

    // With several sessions, as in a triathlon, no single total or sport is right.
    const session = data.sessions?.length === 1 ? data.sessions[0]! : undefined;
    const strength = session?.sub_sport === "strength_training";
    const style = strength || PLAIN.has(String(session?.sub_sport ?? "generic")) ? undefined : String(session!.sub_sport);
    const start = session?.start_time ? new Date(session.start_time) : samples.start;
    const shift = (samples.start.getTime() - start.getTime()) / 1000;
    const summary: Record<string, { average?: number; max?: number }> = {
      heart_rate: known({ average: session?.avg_heart_rate, max: session?.max_heart_rate }),
      power: known({ average: session?.avg_power, max: session?.max_power }),
      speed: known({ average: session?.enhanced_avg_speed ?? session?.avg_speed, max: session?.enhanced_max_speed ?? session?.max_speed }),
    };
    return {
      file,
      recording: {
        format: "fit",
        ...known({
          source: data.file_ids?.[0]?.manufacturer === undefined ? undefined : String(data.file_ids[0].manufacturer),
          sport: strength ? "strength" : sportOf(session?.sport),
          style,
          moving: session?.total_timer_time,
          distance: session?.total_distance || undefined,
          ascent: session?.total_ascent,
        }),
        ...samples,
        start,
        end: session?.total_elapsed_time ? new Date(start.getTime() + session.total_elapsed_time * 1000) : samples.end,
        times: samples.times.map((t) => t + shift),
        summary: Object.fromEntries(Object.entries(summary).filter(([, s]) => Object.keys(s).length)),
      },
    };
  },
});
