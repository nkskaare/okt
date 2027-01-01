import type { Measurement, Pack, Plan, Session, Vocabulary } from "open-exercise-specification";

export type * from "open-exercise-specification";
export type Dimensions = Vocabulary["dimensions"];

// What the app stores.

/** A log is nothing but its pins. It never changes, so neither do they. */
export interface Log {
  id: string;
  packs: string[];
  createdAt: Date;
}
export interface StoredSession {
  id: string;
  logId: string;
  revision: number;
  session: Session;
}
/** A plan as it was saved at one time. */
export interface PlanVersion {
  revision: number;
  /** When it was saved, in UTC. */
  at: string;
  /** What was done, in a few words. */
  message?: string;
  plan: Plan;
}
/** Found by the ID in the plan. Unlike a log, it may change at any time, but every version is kept. */
export interface StoredPlan extends PlanVersion {
  /** The ones before this, oldest first. */
  versions: PlanVersion[];
}
export interface FrozenPack {
  /** pack@version */
  id: string;
  hash: string;
  yaml: string;
  content: Pack;
}
export interface Alias {
  name: string;
  exercise: string;
}

/** What a watch or another device recorded during a session. */
export interface Recording {
  id: string;
  format: string;
  /** Who made the device, such as garmin. */
  source?: string;
  sport?: string;
  /** What the device calls a special form of the sport, such as treadmill. */
  style?: string;
  start: Date;
  end: Date;
  /** Seconds without pauses. */
  moving?: number;
  distance?: number;
  ascent?: number;
  /** Averages and maximums as the device gave them, by dimension. */
  summary: Record<string, { average?: number; max?: number }>;
  /** Seconds since the start, one per sample. */
  times: number[];
  /** Samples in the dimension's stored unit, by dimension. Null where one is missing. */
  series: Record<string, (number | null)[]>;
}
export interface StoredMeasurement {
  id: string;
  logId: string;
  measurement: Measurement;
}
