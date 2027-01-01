import { Binary, MongoClient, MongoServerError, ObjectId, type Collection } from "mongodb";
import type { DiaryStore } from "../core/ports.ts";
import { recordingFile } from "../core/recordings.ts";
import type { Alias, FrozenPack, Log, Plan, Recording, Session, StoredMeasurement, StoredPlan, StoredSession } from "../core/types.ts";
import type { View } from "../core/views.ts";

type WithoutId<T> = Omit<T, "id">;
type LogDoc = WithoutId<Log> & { _id: string };
type PackDoc = WithoutId<FrozenPack> & { _id: string };
interface SessionDoc {
  _id: ObjectId;
  logId: string;
  revision: number;
  /** The start as a real date, for sorting and analytics. A start without a time counts as midnight UTC. */
  startAt: Date;
  session: Session;
}
type RecordingDoc = WithoutId<Recording> & { _id: string; addedAt: Date };
type FileDoc = { _id: string; data: Binary };
type MeasurementDoc = WithoutId<StoredMeasurement> & { _id: string; at: Date };
interface PacksOffDoc {
  _id: "packsOff";
  names: string[];
}
interface HeightDoc {
  _id: "height";
  metres: number;
}
type PlanDoc = StoredPlan & { _id: string };
interface ViewsDoc {
  _id: "views";
  views: View[];
}
/** A list, since a sport can have any name and a field cannot. */
interface SportIconsDoc {
  _id: "sportIcons";
  icons: { sport: string; icon: string }[];
}
interface AliasDoc extends Alias {
  _id: string;
}

const isDuplicate = (e: unknown) => e instanceof MongoServerError && e.code === 11000;
const ignoreDuplicate = (e: unknown) => {
  if (!isDuplicate(e)) throw e;
};
const toStored = (d: SessionDoc): StoredSession => ({ id: d._id.toHexString(), logId: d.logId, revision: d.revision, session: d.session });
const aliasKey = (name: string) => name.toLowerCase().replace(/[-_\s]+/g, " ").trim();

/** Logs and packs are only ever inserted, never updated. */
export class MongoStore implements DiaryStore {
  private readonly client: MongoClient;
  private readonly logDocs: Collection<LogDoc>;
  private readonly packDocs: Collection<PackDoc>;
  private readonly sessionDocs: Collection<SessionDoc>;
  private readonly aliasDocs: Collection<AliasDoc>;
  private readonly recordingDocs: Collection<RecordingDoc>;
  /** The files as they came. Apart from the samples, since a document holds at most 16 MB. */
  private readonly fileDocs: Collection<FileDoc>;
  private readonly measurementDocs: Collection<MeasurementDoc>;
  private readonly planDocs: Collection<PlanDoc>;
  private readonly settingDocs: Collection<PacksOffDoc | HeightDoc | ViewsDoc | SportIconsDoc>;

  private constructor(client: MongoClient) {
    this.client = client;
    const db = client.db();
    this.logDocs = db.collection("logs");
    this.packDocs = db.collection("packs");
    this.sessionDocs = db.collection("sessions");
    this.aliasDocs = db.collection("aliases");
    this.recordingDocs = db.collection("recordings");
    this.fileDocs = db.collection("files");
    this.measurementDocs = db.collection("measurements");
    this.planDocs = db.collection("plans");
    this.settingDocs = db.collection("settings");
  }

  static async connect(url: string): Promise<MongoStore> {
    const store = new MongoStore(await new MongoClient(url, { ignoreUndefined: true }).connect());
    await store.sessionDocs.createIndex({ logId: 1, "session.id": 1 }, { unique: true });
    await store.sessionDocs.createIndex({ startAt: -1, _id: -1 });
    return store;
  }
  close = () => this.client.close();

  async packs() {
    return (await this.packDocs.find().toArray()).map(({ _id, ...pack }) => ({ id: _id, ...pack }));
  }
  async addPack({ id, ...pack }: FrozenPack) {
    await this.packDocs.insertOne({ _id: id, ...pack }).catch(ignoreDuplicate);
    const { _id, ...kept } = (await this.packDocs.findOne({ _id: id }))!;
    return { id: _id, ...kept };
  }

  async packsOff() {
    const doc = await this.settingDocs.findOne({ _id: "packsOff" }) as PacksOffDoc | null;
    return doc?.names ?? [];
  }
  async setPackOff(name: string, off: boolean) {
    await this.settingDocs.updateOne({ _id: "packsOff" }, off ? { $addToSet: { names: name } } : { $pull: { names: name } }, { upsert: true });
  }

  async height() {
    const doc = await this.settingDocs.findOne({ _id: "height" }) as HeightDoc | null;
    return doc?.metres ?? null;
  }
  async setHeight(metres: number | null) {
    if (metres === null) await this.settingDocs.deleteOne({ _id: "height" });
    else await this.settingDocs.updateOne({ _id: "height" }, { $set: { metres } }, { upsert: true });
  }

  async views() {
    const doc = await this.settingDocs.findOne({ _id: "views" }) as ViewsDoc | null;
    return doc?.views ?? null;
  }
  async sportIcons() {
    const doc = await this.settingDocs.findOne({ _id: "sportIcons" }) as SportIconsDoc | null;
    return Object.fromEntries((doc?.icons ?? []).map(({ sport, icon }) => [sport, icon]));
  }
  async setSportIcon(sport: string, icon: string | null) {
    const others = { $filter: { input: { $ifNull: ["$icons", []] }, cond: { $ne: ["$$this.sport", { $literal: sport }] } } };
    await this.settingDocs.updateOne({ _id: "sportIcons" }, [{ $set: { icons: { $concatArrays: [others, icon === null ? [] : [{ $literal: { sport, icon } }]] } } }], { upsert: true });
  }
  async setViews(views: View[]) {
    await this.settingDocs.updateOne({ _id: "views" }, { $set: { views } }, { upsert: true });
  }

  async logs() {
    return (await this.logDocs.find().sort({ createdAt: 1 }).toArray()).map(({ _id, ...log }) => ({ id: _id, ...log }));
  }
  async addLog({ id, ...log }: Log) {
    await this.logDocs.insertOne({ _id: id, ...log }).catch(ignoreDuplicate);
  }

  async sessions(limit = 0) {
    return (await this.sessionDocs.find().sort({ startAt: -1, _id: -1 }).limit(limit).toArray()).map(toStored);
  }
  async session(id: string) {
    const doc = ObjectId.isValid(id) ? await this.sessionDocs.findOne({ _id: new ObjectId(id) }) : null;
    return doc && toStored(doc);
  }
  async addSession(logId: string, session: Session) {
    const doc = { _id: new ObjectId(), logId, revision: 1, startAt: new Date(session.start), session };
    try {
      await this.sessionDocs.insertOne(doc);
      return toStored(doc);
    } catch (e) {
      ignoreDuplicate(e);
      return null;
    }
  }
  async replaceSession(id: string, revision: number, session: Session) {
    if (!ObjectId.isValid(id)) return null;
    const doc = await this.sessionDocs.findOneAndUpdate(
      { _id: new ObjectId(id), revision },
      { $set: { session, startAt: new Date(session.start) }, $inc: { revision: 1 } },
      { returnDocument: "after" },
    );
    return doc && toStored(doc);
  }
  async deleteSession(id: string, revision: number) {
    return ObjectId.isValid(id) && (await this.sessionDocs.deleteOne({ _id: new ObjectId(id), revision })).deletedCount === 1;
  }

  async plans() {
    return (await this.planDocs.find().sort({ _id: 1 }).toArray()).map(({ _id, ...stored }) => stored);
  }
  async addPlan(plan: Plan, at: string) {
    const stored = { revision: 1, at, plan, versions: [] };
    try {
      await this.planDocs.insertOne({ _id: plan.plan, ...stored });
      return stored;
    } catch (e) {
      ignoreDuplicate(e);
      return null;
    }
  }
  async replacePlan(revision: number, plan: Plan, at: string, message?: string) {
    // In one step, so no version can be lost.
    const doc = await this.planDocs.findOneAndUpdate({ _id: plan.plan, revision }, [{ $set: {
      versions: { $concatArrays: ["$versions", [{ revision: "$revision", at: "$at", message: "$message", plan: "$plan" }]] },
      revision: revision + 1, at, plan: { $literal: plan }, message: message === undefined ? "$$REMOVE" : { $literal: message },
    } }], { returnDocument: "after" });
    if (!doc) return null;
    const { _id, ...stored } = doc;
    return stored;
  }
  async deletePlan(id: string, revision: number) {
    return (await this.planDocs.deleteOne({ _id: id, revision })).deletedCount > 0;
  }

  async aliases() {
    return (await this.aliasDocs.find().sort({ _id: 1 }).toArray()).map(({ name, exercise }) => ({ name, exercise }));
  }
  async putAlias({ name, exercise }: Alias) {
    await this.aliasDocs.replaceOne({ _id: aliasKey(name) }, { name, exercise }, { upsert: true });
  }
  async deleteAlias(name: string) {
    await this.aliasDocs.deleteOne({ _id: aliasKey(name) });
  }

  async addRecording({ id, ...recording }: Recording, file: Uint8Array, addedAt: Date) {
    await this.fileDocs.insertOne({ _id: id, data: new Binary(file) }).catch(ignoreDuplicate);
    await this.recordingDocs.insertOne({ _id: id, addedAt, ...recording }).catch(ignoreDuplicate);
  }
  async recording(id: string) {
    const doc = await this.recordingDocs.findOne({ _id: id });
    if (!doc) return null;
    const { _id, addedAt, ...recording } = doc;
    return { id: _id, ...recording };
  }
  async sessionWithFile(file: string) {
    const doc = await this.sessionDocs.findOne({ "session.sensors.file": file });
    return doc && toStored(doc);
  }
  async deleteUnusedRecordings(ids: string[], addedBefore: Date) {
    const candidates = await this.recordingDocs.find({ $or: [{ _id: { $in: ids } }, { addedAt: { $lt: addedBefore } }] }).project<{ _id: string; format: string }>({ format: 1 }).toArray();
    const used = new Set(await this.sessionDocs.distinct("session.sensors.file"));
    const unused = candidates.filter((r) => !used.has(recordingFile({ id: r._id, format: r.format }))).map((r) => r._id);
    if (!unused.length) return;
    await this.recordingDocs.deleteMany({ _id: { $in: unused } });
    await this.fileDocs.deleteMany({ _id: { $in: unused } });
  }

  async measurements(limit = 0) {
    return (await this.measurementDocs.find().sort({ at: -1, _id: 1 }).limit(limit).toArray()).map(({ _id, at, ...m }) => ({ id: _id, ...m }));
  }
  async putMeasurement({ id, logId, measurement }: StoredMeasurement) {
    await this.measurementDocs.updateOne({ _id: id }, { $set: { measurement, at: new Date(measurement.at) }, $setOnInsert: { logId } }, { upsert: true });
  }
  async deleteMeasurement(id: string) {
    await this.measurementDocs.deleteOne({ _id: id });
  }
}
