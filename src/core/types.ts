import type { Pack, Session, Vocabulary } from "open-exercise-specification";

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
