import { MongoClient, MongoServerError, ObjectId, type Collection } from "mongodb";
import type { DiaryStore } from "../core/ports.ts";
import type { Alias, FrozenPack, Log, Session, StoredSession } from "../core/types.ts";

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

  private constructor(client: MongoClient) {
    this.client = client;
    const db = client.db();
    this.logDocs = db.collection("logs");
    this.packDocs = db.collection("packs");
    this.sessionDocs = db.collection("sessions");
    this.aliasDocs = db.collection("aliases");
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

  async aliases() {
    return (await this.aliasDocs.find().sort({ _id: 1 }).toArray()).map(({ name, exercise }) => ({ name, exercise }));
  }
  async putAlias({ name, exercise }: Alias) {
    await this.aliasDocs.replaceOne({ _id: aliasKey(name) }, { name, exercise }, { upsert: true });
  }
  async deleteAlias(name: string) {
    await this.aliasDocs.deleteOne({ _id: aliasKey(name) });
  }
}
