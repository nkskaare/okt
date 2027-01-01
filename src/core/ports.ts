import type { Alias, Dimensions, Exercise, FrozenPack, Log, PerformedSet, Plan, Problem, Recording, Session, StoredMeasurement, StoredPlan, StoredSession } from "./types.ts";
import type { View } from "./views.ts";

// Everything the core needs from outside. Each port has its adapters in
// src/adapters, and src/main.ts chooses between them.

/** Storage. There is deliberately no way to change a log or a pack. */
export interface DiaryStore {
  packs(): Promise<FrozenPack[]>;
  /** Keeps the pack that is already there if the ID is taken, and returns the one kept. */
  addPack(pack: FrozenPack): Promise<FrozenPack>;
  /** Names of packs that new sessions do not use. */
  packsOff(): Promise<string[]>;
  setPackOff(name: string, off: boolean): Promise<void>;
  /** The person's height in metres. A setting, since the format has no place for it. */
  height(): Promise<number | null>;
  setHeight(metres: number | null): Promise<void>;
  /** What Analytics shows. Null until something is chosen. */
  views(): Promise<View[] | null>;
  setViews(views: View[]): Promise<void>;
  /** Icons the user chose, by sport. */
  sportIcons(): Promise<Record<string, string>>;
  /** Null to forget it. */
  setSportIcon(sport: string, icon: string | null): Promise<void>;
  logs(): Promise<Log[]>;
  /** Does nothing if the log exists. */
  addLog(log: Log): Promise<void>;
  /** Newest first. */
  sessions(limit?: number): Promise<StoredSession[]>;
  session(id: string): Promise<StoredSession | null>;
  /** Null if the log already has a session with this session.id. */
  addSession(logId: string, session: Session): Promise<StoredSession | null>;
  /** Null if the stored revision is no longer the given one. */
  replaceSession(id: string, revision: number, session: Session): Promise<StoredSession | null>;
  deleteSession(id: string, revision: number): Promise<boolean>;
  /** By ID. */
  plans(): Promise<StoredPlan[]>;
  /** Null if the ID is taken. */
  addPlan(plan: Plan, at: string): Promise<StoredPlan | null>;
  /** Keeps the one before among the versions. Null if the stored revision is no longer the given one. */
  replacePlan(revision: number, plan: Plan, at: string, message?: string): Promise<StoredPlan | null>;
  /** With all its versions. */
  deletePlan(id: string, revision: number): Promise<boolean>;
  aliases(): Promise<Alias[]>;
  putAlias(alias: Alias): Promise<void>;
  deleteAlias(name: string): Promise<void>;
  /** Does nothing if the recording exists. */
  addRecording(recording: Recording, file: Uint8Array, addedAt: Date): Promise<void>;
  recording(id: string): Promise<Recording | null>;
  /** The session that has this file as a sensor. */
  sessionWithFile(file: string): Promise<StoredSession | null>;
  /** Deletes recordings that no session has, if they are listed or were added before the given time. */
  deleteUnusedRecordings(ids: string[], addedBefore: Date): Promise<void>;
  /** Newest first. */
  measurements(limit?: number): Promise<StoredMeasurement[]>;
  /** Replaces the value if the ID is taken. It then stays in the log it was in. */
  putMeasurement(measurement: StoredMeasurement): Promise<void>;
  deleteMeasurement(id: string): Promise<void>;
}

/** The specification: its vocabulary, published packs and validator. */
export interface Specification {
  dimensions: Dimensions;
  /** YAML text of every published pack version. */
  packs: string[];
  /** Kilograms lifted in one set, by the spec's formula. `bodyweight` is the share of body weight. Null if it is not known. */
  loadOf(exercise: Exercise, set: PerformedSet, from: { bodyweight?: number; bodyMass: number | null }): number | null;
  /** Check one YAML file, looking up definitions in the given packs. */
  validate(yaml: string, packs: string[]): Problem[];
}

/** Any AI model that can answer in JSON, remote or local. */
export interface LanguageModel {
  name: string;
  /** The answer is not trusted: the core checks it against the schema again. */
  complete(request: { system: string; user: string; schema: Record<string, unknown> }): Promise<unknown>;
}

/** Speech to text. Not needed for dictation tools that type into the text box. */
export interface Transcriber {
  name: string;
  /** `hint` has words that are likely to be said, so they are spelled right. */
  transcribe(audio: Uint8Array<ArrayBuffer>, mimeType: string, hint?: string): Promise<string>;
  /** Throws ServiceError, with what is wrong, if it cannot be used now. */
  check(): Promise<void>;
}

/** Reads the files of watches and other devices. */
export interface RecordingReader {
  /** Null if the file is of a kind this reader does not know. Throws UnreadableFile if it is broken. */
  read(file: Uint8Array): Promise<ReadRecording | null>;
}
export interface ReadRecording {
  recording: Omit<Recording, "id">;
  /** The file itself, unpacked if it came in an archive. */
  file: Uint8Array;
}
/** The message is shown to the user. */
export class UnreadableFile extends Error {}

/** An adapter's outside service failed. The message is shown to the user. */
export class ServiceError extends Error {}
