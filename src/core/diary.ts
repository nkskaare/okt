import type { DiaryStore, LanguageModel, Specification, Transcriber } from "./ports.ts";
import type { Alias, FrozenPack, Log, Problem, Session, StoredSession } from "./types.ts";
import { Answer, answerSchema, systemPrompt, toDraft, userPrompt, type Context, type Draft, type Line } from "./interpret.ts";
import { Definitions } from "./definitions.ts";
import { latestPins, logIdOf, readPack } from "./packs.ts";
import { exportDiary } from "./export.ts";
import { dateIn } from "./time.ts";
import { toYaml } from "./yaml.ts";

export const SPEC_VERSION = "0.1";

/** What was sent breaks the format. */
export class Invalid extends Error {
  readonly problems: Problem[];
  constructor(problems: Problem[]) {
    super(problems.map((p) => (p.where ? `${p.where}: ${p.message}` : p.message)).join("\n"));
    this.problems = problems;
  }
}
/** Something else changed first, or a published pack would have to change. */
export class Conflict extends Error {}
export class NotFound extends Error {}
/** The feature is not set up on this server. */
export class NotAvailable extends Error {}

export interface Outside {
  store: DiaryStore;
  spec: Specification;
  model: LanguageModel | null;
  transcriber: Transcriber | null;
  now?: () => Date;
}

export class Diary {
  private readonly shipped: FrozenPack[];
  private readonly outside: Outside;

  constructor(outside: Outside) {
    this.outside = outside;
    this.shipped = outside.spec.packs.map(readPack);
  }

  private now = () => this.outside.now?.() ?? new Date();

  /**
   * Every pack version there is. Once a log has pinned a version, the copy frozen
   * with it wins over the spec's file, so changing that file cannot change history.
   */
  private async allPacks() {
    const frozen = await this.outside.store.packs();
    const byId = new Map(this.shipped.map((p) => [p.id, p]));
    const changed = frozen.filter((p) => byId.has(p.id) && byId.get(p.id)!.hash !== p.hash).map((p) => p.id);
    for (const p of frozen) byId.set(p.id, p);
    return { packs: [...byId.values()], changed };
  }

  private async pinsOf(logId: string | undefined, packs: FrozenPack[]): Promise<string[]> {
    if (!logId) return latestPins(packs);
    const log = (await this.outside.store.logs()).find((l) => l.id === logId);
    if (!log) throw new NotFound("There is no such log.");
    return log.packs;
  }

  private check(session: Session, pins: string[], packs: FrozenPack[], aliases: Alias[] = []): Problem[] {
    const log = {
      version: SPEC_VERSION,
      packs: pins,
      ...(aliases.length && { aliases: Object.fromEntries(aliases.map((a) => [a.name, a.exercise])) }),
      sessions: [session],
    };
    return this.outside.spec.validate(toYaml(log), packs.map((p) => p.yaml))
      .map((p) => ({ ...p, where: p.where.replace(/^sessions\.0\.?/, "") }));
  }

  /** What the app needs to show and edit sessions. */
  async overview() {
    const { packs, changed } = await this.allPacks();
    return {
      packs: packs.map((p) => p.content),
      ownPack: packs.filter((p) => p.content.pack === "my").sort((a, b) => a.content.version.localeCompare(b.content.version, "en", { numeric: true })).at(-1)?.yaml ?? null,
      pins: latestPins(packs),
      logs: await this.outside.store.logs(),
      aliases: await this.outside.store.aliases(),
      dimensions: this.outside.spec.dimensions,
      model: this.outside.model?.name ?? null,
      transcriber: this.outside.transcriber?.name ?? null,
      /** Packs whose file changed after a log pinned them. */
      changedPacks: changed,
    };
  }

  /** Words to a draft. Stores nothing. */
  async interpret(said: Line[], timeZone: string, current?: Session, logId?: string): Promise<Draft> {
    const { model, spec, store } = this.outside;
    if (!model) throw new NotAvailable("No AI model is set up. You can still add exercises by hand.");
    const { packs } = await this.allPacks();
    const pins = await this.pinsOf(logId, packs);
    const definitions = definitionsFor(pins, packs);
    const aliases = (await store.aliases()).filter((a) => definitions.exercise(a.exercise));
    const context: Context = { said, current, definitions, aliases, timeZone, dimensions: spec.dimensions, today: dateIn(this.now(), timeZone) };

    const ask = async (previous?: { answer: unknown; problems: Problem[] }) => {
      const answer = await model.complete({ system: systemPrompt(context), user: userPrompt(context, previous), schema: answerSchema() });
      const parsed = Answer.safeParse(answer);
      if (!parsed.success) {
        return { answer, draft: null, problems: parsed.error.issues.map((i) => ({ code: "draft", where: i.path.join("."), message: i.message })) };
      }
      const draft = toDraft(parsed.data, context);
      draft.problems.push(...this.check(draft.session, pins, packs, draft.aliases));
      return { answer, draft, problems: draft.problems };
    };

    let result = await ask();
    if (result.problems.length) result = await ask(result);
    if (!result.draft) throw new Invalid(result.problems);
    return result.draft;
  }

  async transcribe(audio: Uint8Array<ArrayBuffer>, mimeType: string): Promise<string> {
    if (!this.outside.transcriber) throw new NotAvailable("Speech to text is not set up.");
    return this.outside.transcriber.transcribe(audio, mimeType);
  }

  sessions = (limit?: number) => this.outside.store.sessions(limit);

  /** Validate and store a new session. No AI is involved. */
  async add(session: Session, aliases: Alias[] = []): Promise<StoredSession> {
    const { store } = this.outside;
    const { packs } = await this.allPacks();
    const pins = latestPins(packs);
    const problems = this.check(session, pins, packs, aliases);
    if (problems.length) throw new Invalid(problems);

    const log = await this.openLog(pins, packs);
    const base = `${session.start.slice(0, 10)}-${slug(session.sport ?? "") || "session"}`;
    let stored: StoredSession | null = null;
    for (let n = 1; !stored; n++) stored = await store.addSession(log.id, { ...session, id: n === 1 ? base : `${base}-${n}` });
    for (const a of aliases) await store.putAlias(a);
    return stored;
  }

  /** The log with exactly these pins. New pins make a new log; nothing changes an existing one. */
  private async openLog(pins: string[], packs: FrozenPack[]): Promise<Log> {
    const log = { id: logIdOf(pins), packs: pins, createdAt: this.now() };
    for (const pin of pins) {
      const pack = packs.find((p) => p.id === pin)!;
      const kept = await this.outside.store.addPack(pack);
      if (kept.hash !== pack.hash) throw new Conflict(`${pin} was just published with other contents. Try again.`);
    }
    await this.outside.store.addLog(log);
    return log;
  }

  /** Correct a session. It stays in its log, and is read with that log's packs. */
  async replace(id: string, revision: number, session: Session, aliases: Alias[] = []): Promise<StoredSession> {
    const { store } = this.outside;
    const before = await store.session(id);
    if (!before) throw new NotFound("This session no longer exists.");
    const { packs } = await this.allPacks();
    const problems = this.check({ ...session, id: before.session.id }, await this.pinsOf(before.logId, packs), packs, aliases);
    if (problems.length) throw new Invalid(problems);
    const stored = await store.replaceSession(id, revision, { ...session, id: before.session.id });
    if (!stored) throw new Conflict("This session was changed somewhere else. Reload and try again.");
    for (const a of aliases) await store.putAlias(a);
    return stored;
  }

  async delete(id: string, revision: number): Promise<void> {
    if (!(await this.outside.store.deleteSession(id, revision))) throw new Conflict("This session was changed or deleted somewhere else. Reload and try again.");
  }

  deleteAlias = (name: string) => this.outside.store.deleteAlias(name);

  /** Publish a version of the user's own pack. It can never be changed afterwards. */
  async publishPack(yaml: string): Promise<string> {
    const { packs } = await this.allPacks();
    // Validate first: only then is the text known to be a pack.
    const problems = this.outside.spec.validate(yaml, packs.map((p) => p.yaml)).filter((p) => p.code !== "duplicate_pack");
    if (problems.length) throw new Invalid(problems);
    const pack = readPack(yaml);
    if (pack.content.pack !== "my") throw new Invalid([{ code: "pack", where: "pack", message: "your own pack must be called my" }]);
    const kept = await this.outside.store.addPack(pack);
    if (kept.hash !== pack.hash) throw new Conflict(`${pack.id} is already published and cannot change. Raise its version to publish this.`);
    return pack.id;
  }

  /** One file that another AI can read without any other context. */
  async export(): Promise<string> {
    const { packs } = await this.allPacks();
    return exportDiary({
      specVersion: SPEC_VERSION,
      logs: await this.outside.store.logs(),
      sessions: await this.outside.store.sessions(),
      aliases: await this.outside.store.aliases(),
      packs: packs.map((p) => p.content),
      dimensions: this.outside.spec.dimensions,
      now: this.now(),
    });
  }
}

const definitionsFor = (pins: string[], packs: FrozenPack[]) => new Definitions(pins.map((pin) => packs.find((p) => p.id === pin)!.content));

const slug = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
