import { createHash } from "node:crypto";
import type { z } from "zod";
import type { DiaryStore, LanguageModel, RecordingReader, Specification, Transcriber } from "./ports.ts";
import type { Alias, FrozenPack, Log, Measurement, Plan, Problem, Recording, Session, StoredMeasurement, StoredPlan, StoredSession } from "./types.ts";
import { Answer, answerSchema, sameAgain, systemPrompt, toDraft, userPrompt, type Context, type Draft, type Line } from "./interpret.ts";
import { ChangeAnswer, PlanAnswer, planSchema, planSystemPrompt, planUserPrompt, toPlanDraft, type PlanContext, type PlanDraft } from "./draft-plan.ts";
import { inOrder, plannedSession, sessionsOf, type Logged } from "./plans.ts";
import { Definitions } from "./definitions.ts";
import { isPrerelease, latestPins, logIdOf, readPack } from "./packs.ts";
import { analyse, curveOf, type Analytics, type Curve } from "./analytics.ts";
import type { Slice, View } from "./views.ts";
import { exportDiary } from "./export.ts";
import { dateIn } from "./time.ts";
import { withNewNames, withOwnSchedules } from "./renamed.ts";
import { recordingFile, recordingIdOf, withRecording } from "./recordings.ts";
import { parseAmount } from "./units.ts";
import { fromYaml, toYaml } from "./yaml.ts";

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
  recordings: RecordingReader;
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
   * Every pack version there is. The spec's prerelease versions are used as they are
   * now. For any other that a log has pinned, the copy frozen with it wins over the
   * spec's file, so changing that file cannot change history.
   */
  private async allPacks() {
    const frozen = await this.outside.store.packs();
    const byId = new Map(this.shipped.map((p) => [p.id, p]));
    const kept = frozen.filter((p) => !this.followsSpec(p));
    const changed = kept.filter((p) => byId.has(p.id) && byId.get(p.id)!.hash !== p.hash).map((p) => p.id);
    for (const p of kept) byId.set(p.id, p);
    return { packs: [...byId.values()], changed };
  }

  private followsSpec = (pack: FrozenPack) => isPrerelease(pack) && this.shipped.some((p) => p.id === pack.id);

  /** Stored sessions, in the words the packs use now. */
  private async inNewNames(sessions: StoredSession[]): Promise<StoredSession[]> {
    const [{ packs }, logs] = await Promise.all([this.allPacks(), this.outside.store.logs()]);
    const byLog = new Map(logs.map((l) => [l.id, definitionsFor(l.packs, packs)]));
    return sessions.map((s) => ({ ...s, session: withNewNames(s.session, byLog.get(s.logId)!) }));
  }

  /** What in the diary the spec no longer accepts, after it changed. */
  async misfits(): Promise<string[]> {
    const { packs } = await this.allPacks();
    const sessions = await this.sessions();
    const plans = (await this.plans()).flatMap(({ plan }) => this.checkPlan(plan, packs).map((p) => `plan ${plan.plan}, ${p.where}: ${p.message}`));
    return [...plans, ...(await this.outside.store.logs()).flatMap((log) => {
      const own = sessions.filter((s) => s.logId === log.id).map((s) => s.session);
      return this.validate(log.packs, packs, { sessions: own }).map((p) => `${p.where.replace(/^sessions\.(\d+)/, (_, i) => own[Number(i)]!.id)}: ${p.message}`);
    })];
  }

  private async pinsOf(logId: string | undefined, packs: FrozenPack[]): Promise<string[]> {
    if (!logId) return latestPins(packs, await this.outside.store.packsOff());
    const log = (await this.outside.store.logs()).find((l) => l.id === logId);
    if (!log) throw new NotFound("There is no such log.");
    return log.packs;
  }

  private check(session: Session, pins: string[], packs: FrozenPack[], aliases: Alias[] = []): Problem[] {
    return this.validate(pins, packs, {
      ...(aliases.length && { aliases: Object.fromEntries(aliases.map((a) => [a.name, a.exercise])) }),
      sessions: [session],
    }).map((p) => ({ ...p, where: p.where.replace(/^sessions\.0\.?/, "") }));
  }

  private validate(pins: string[], packs: FrozenPack[], contents: object): Problem[] {
    return this.outside.spec.validate(toYaml({ version: SPEC_VERSION, packs: pins, ...contents }), packs.map((p) => p.yaml));
  }

  /** The spec does not check that a sensor's file exists. */
  private async checkFiles(session: Session): Promise<Problem[]> {
    const problems: Problem[] = [];
    for (const [i, { file }] of (session.sensors ?? []).entries()) {
      if (!file) continue;
      const recording = await this.outside.store.recording(recordingIdOf(file));
      if (!recording || recordingFile(recording) !== file) problems.push({ code: "file", where: `sensors.${i}.file`, message: "is not in the diary. Add the watch file again." });
    }
    return problems;
  }

  /** What the app needs to show and edit sessions. */
  async overview() {
    const { packs, changed } = await this.allPacks();
    const content = (id: string) => packs.find((p) => p.id === id)!.content;
    return {
      packs: packs.map((p) => p.content),
      latest: latestPins(packs).map(content),
      ownPack: packs.find((p) => p.id === latestPins(packs).find((pin) => pin.startsWith("my@")))?.yaml ?? null,
      /** What new sessions use. */
      pins: await this.pinsOf(undefined, packs),
      packsOff: await this.outside.store.packsOff(),
      views: await this.outside.store.views(),
      height: await this.outside.store.height(),
      bodyMass: await this.latestBodyMass(),
      logs: await this.outside.store.logs(),
      plans: await this.plans(),
      aliases: await this.outside.store.aliases(),
      dimensions: this.outside.spec.dimensions,
      model: this.outside.model?.name ?? null,
      transcriber: this.outside.transcriber?.name ?? null,
      /** Packs whose file changed after a log pinned them. */
      changedPacks: changed,
    };
  }

  /** What the person weighed last. Every session after it uses it, until there is a newer one. */
  private async latestBodyMass(): Promise<Measurement | null> {
    const readings = await this.outside.store.measurements();
    return readings.find(({ measurement: m }) => m.dimension === "body_mass" && Date.parse(m.at) <= this.now().getTime())?.measurement ?? null;
  }

  /** Metres, or null to forget it. */
  async setHeight(metres: number | null): Promise<void> {
    if (metres !== null && !(metres >= 0.5 && metres <= 2.8)) throw new Invalid([{ code: "height", where: "", message: "Your height must be between 50 and 280 cm." }]);
    await this.outside.store.setHeight(metres);
  }

  /** Words to a draft. Stores nothing. */
  async interpret(said: Line[], timeZone: string, current?: Session, logId?: string): Promise<Draft> {
    const repeated = sameAgain(said, current);
    if (repeated) return { session: repeated, questions: [], aliases: [], problems: [], unsaid: [] };
    const { model, spec, store } = this.outside;
    if (!model) throw new NotAvailable("No AI model is set up. You can still add exercises by hand.");
    const { packs } = await this.allPacks();
    const pins = await this.pinsOf(logId, packs);
    const definitions = definitionsFor(pins, packs);
    const aliases = (await store.aliases()).filter((a) => definitions.exercise(a.exercise));
    const planned = current?.planned ? plannedSession((await this.plans()).map((p) => p.plan), current.planned) : undefined;
    const context: Context = { said, current, planned, definitions, aliases, timeZone, dimensions: spec.dimensions, today: dateIn(this.now(), timeZone) };

    return this.askTwice(Answer, (previous) => model.complete({ system: systemPrompt(context), user: userPrompt(context, previous), schema: answerSchema() }), (answer) => {
      const draft = toDraft(answer, context);
      draft.problems.push(...this.check(draft.session, pins, packs, draft.aliases));
      return draft;
    });
  }

  /** Ask the AI, and once more with what was wrong with its answer. */
  private async askTwice<A, D extends { problems: Problem[] }>(
    shape: { safeParse(answer: unknown): z.ZodSafeParseResult<A> }, ask: (previous?: { answer: unknown; problems: Problem[] }) => Promise<unknown>, read: (answer: A) => D,
  ): Promise<D> {
    const attempt = async (previous?: { answer: unknown; problems: Problem[] }) => {
      const answer = await ask(previous);
      const parsed = shape.safeParse(answer);
      if (!parsed.success) {
        return { answer, draft: null, problems: parsed.error.issues.map((i) => ({ code: "draft", where: i.path.join("."), message: i.message })) };
      }
      const draft = read(parsed.data);
      return { answer, draft, problems: draft.problems };
    };
    let result = await attempt();
    if (result.problems.length) result = await attempt(result);
    if (!result.draft) throw new Invalid(result.problems);
    return result.draft;
  }

  /** Plans, in the words the packs use now. */
  private async plans(): Promise<StoredPlan[]> {
    const { packs } = await this.allPacks();
    return (await this.outside.store.plans()).map(({ revision, plan: stored }) => {
      const plan = withOwnSchedules(stored);
      const definitions = definitionsFor(plan.packs.filter((pin) => packs.some((p) => p.id === pin)), packs);
      return { revision, plan: plan.sessions ? { ...plan, sessions: plan.sessions.map((s) => withNewNames(s, definitions)) } : plan };
    });
  }

  private checkPlan(plan: Plan, packs: FrozenPack[]): Problem[] {
    // The validator tells a plan from a log by this.
    if (typeof plan.plan !== "string") return [{ code: "plan", where: "", message: "This is not a plan. A plan starts with its ID, such as: plan: winter_base" }];
    return this.outside.spec.validate(toYaml(plan), packs.map((p) => p.yaml));
  }

  /** Words to a new plan, or to changes in one that is saved. Stores nothing. */
  async interpretPlan(said: Line[], timeZone: string, current?: Plan, saved = false): Promise<PlanDraft> {
    const { model, spec, store } = this.outside;
    if (!model) throw new NotAvailable("No AI model is set up. You can still make and change plans by hand.");
    if (saved && !current) throw new NotFound("There is no plan to change.");
    const { packs } = await this.allPacks();
    const pins = await this.pinsOf(undefined, packs);
    const definitions = definitionsFor(pins, packs);
    const context: PlanContext = {
      said, current, saved, definitions, dimensions: spec.dimensions, pins,
      aliases: (await store.aliases()).filter((a) => definitions.exercise(a.exercise)), today: dateIn(this.now(), timeZone),
      others: (await this.plans()).map((p) => p.plan).filter((p) => p.plan !== current?.plan),
      logged: saved ? (await store.sessions(200)).flatMap((s): Logged[] => (s.session.planned ? [{ planned: s.session.planned, date: s.session.start.slice(0, 10), id: s.id }] : [])) : [],
    };
    return this.askTwice<PlanAnswer | ChangeAnswer, PlanDraft>(saved ? ChangeAnswer : PlanAnswer,
      (previous) => model.complete({ system: planSystemPrompt(context), user: planUserPrompt(context, previous), schema: planSchema(saved) }), (answer) => {
        const draft = toPlanDraft(answer, context);
        // A plan that waits for an answer may have no sessions yet.
        if (sessionsOf(draft.plan).length) draft.problems.push(...this.checkPlan(draft.plan, packs));
        return draft;
      });
  }

  /** A plan as text, from a file or another AI. Stores nothing. */
  async readPlan(yaml: string): Promise<Plan> {
    const { packs } = await this.allPacks();
    const plan = fromYaml(yaml) as Plan | null | undefined;
    // What is not YAML at all is for the validator to explain.
    const problems = plan === undefined || (plan && typeof plan === "object" && "plan" in plan) ? this.outside.spec.validate(yaml, packs.map((p) => p.yaml)) : this.checkPlan({} as Plan, packs);
    if (problems.length) throw new Invalid(problems);
    return plan!;
  }

  /** Validate and store a new plan. No AI is involved, here or in the changes below. */
  async addPlan(plan: Plan): Promise<StoredPlan> {
    const problems = this.checkPlan(plan, (await this.allPacks()).packs);
    if (problems.length) throw new Invalid(problems);
    const stored = await this.outside.store.addPlan(inOrder(plan));
    if (!stored) throw new Conflict(`There is already a plan called ${plan.plan}. Give this one another name.`);
    return stored;
  }

  async replacePlan(id: string, revision: number, plan: Plan): Promise<StoredPlan> {
    if (plan.plan !== id) throw new Invalid([{ code: "plan", where: "plan", message: `must stay ${id}, since sessions you have logged refer to it.` }]);
    const problems = this.checkPlan(plan, (await this.allPacks()).packs);
    if (problems.length) throw new Invalid(problems);
    const stored = await this.outside.store.replacePlan(revision, inOrder(plan));
    if (!stored) throw new Conflict("This plan was changed or deleted somewhere else. Reload and try again.");
    return stored;
  }

  /** What was logged from it stays. */
  async deletePlan(id: string, revision: number): Promise<void> {
    if (!(await this.outside.store.deletePlan(id, revision))) throw new Conflict("This plan was changed or deleted somewhere else. Reload and try again.");
  }

  /** What is wrong with speech to text, or null if it works. */
  async speechProblem(): Promise<string | null> {
    const { transcriber } = this.outside;
    if (!transcriber) return "Not set up.";
    return transcriber.check().then(() => null, (e: Error) => e.message);
  }

  async transcribe(audio: Uint8Array<ArrayBuffer>, mimeType: string): Promise<string> {
    if (!this.outside.transcriber) throw new NotAvailable("Speech to text is not set up.");
    // Your own names for exercises are the words it is most likely to get wrong.
    const names = (await this.outside.store.aliases()).slice(-40).map((a) => a.name);
    return this.outside.transcriber.transcribe(audio, mimeType, [...names, "RPE"].join(", "));
  }

  sessions = async (limit?: number) => this.inNewNames(await this.outside.store.sessions(limit));

  /** Sums and trends up to and including today in the given time zone. */
  async analytics(slice: Slice, timeZone: string): Promise<Analytics> {
    const { store, spec } = this.outside;
    const [{ packs }, logs, sessions, measurements] = await Promise.all([this.allPacks(), store.logs(), this.sessions(), store.measurements()]);
    const byLog = new Map(logs.map((l) => [l.id, definitionsFor(l.packs, packs)]));
    return analyse({ sessions, measurements, definitionsOf: (id) => byLog.get(id)!, loadOf: spec.loadOf, dimensions: spec.dimensions, slice, today: dateIn(this.now(), timeZone) });
  }

  /** One session, with what its watch files recorded. */
  async session(id: string): Promise<{ stored: StoredSession; yaml: string; curves: Curve[] }> {
    const found = await this.outside.store.session(id);
    if (!found) throw new NotFound("This session no longer exists.");
    const stored = (await this.inNewNames([found]))[0]!;
    const files = new Set((stored.session.sensors ?? []).flatMap((s) => s.file ?? []));
    const recordings = await Promise.all([...files].map((f) => this.outside.store.recording(recordingIdOf(f))));
    return { stored, yaml: toYaml(stored.session), curves: recordings.filter((r) => r !== null).map((r) => curveOf(r)) };
  }

  /** Body weight said along with a session, as the reading it is. */
  private weighed({ start }: Session, value?: number): Measurement[] {
    if (value === undefined) return [];
    if (start.length <= 10) throw new Invalid([{ code: "start", where: "start", message: "needs a time of day when you give your body weight, since a reading has one. Add it, or leave the weight out." }]);
    return [{ at: start, dimension: "body_mass", value }];
  }

  /** Validate and store a new session. No AI is involved. */
  async add(session: Session, aliases: Alias[] = [], bodyMass?: number): Promise<StoredSession> {
    const { store } = this.outside;
    const { packs } = await this.allPacks();
    const pins = await this.pinsOf(undefined, packs);
    const readings = this.weighed(session, bodyMass);
    const problems = [...this.check(session, pins, packs, aliases), ...await this.checkFiles(session), ...this.validate(pins, packs, { measurements: readings })];
    if (problems.length) throw new Invalid(problems);

    const log = await this.openLog(pins, packs);
    const base = `${session.start.slice(0, 10)}-${slug(session.sport ?? "") || "session"}`;
    let stored: StoredSession | null = null;
    for (let n = 1; !stored; n++) stored = await store.addSession(log.id, { ...session, id: n === 1 ? base : `${base}-${n}` });
    for (const a of aliases) await store.putAlias(a);
    await this.putMeasurements(log.id, readings);
    return stored;
  }

  /** The log with exactly these pins. New pins make a new log; nothing changes an existing one. */
  private async openLog(pins: string[], packs: FrozenPack[]): Promise<Log> {
    const log = { id: logIdOf(pins), packs: pins, createdAt: this.now() };
    for (const pin of pins) {
      const pack = packs.find((p) => p.id === pin)!;
      const kept = await this.outside.store.addPack(pack);
      if (kept.hash !== pack.hash && !this.followsSpec(pack)) throw new Conflict(`${pin} was just published with other contents. Try again.`);
    }
    await this.outside.store.addLog(log);
    return log;
  }

  /** Correct a session. It stays in its log, and is read with that log's packs. */
  async replace(id: string, revision: number, session: Session, aliases: Alias[] = [], bodyMass?: number): Promise<StoredSession> {
    const { store } = this.outside;
    const before = await store.session(id);
    if (!before) throw new NotFound("This session no longer exists.");
    const { packs } = await this.allPacks();
    const pins = await this.pinsOf(before.logId, packs);
    const readings = this.weighed(session, bodyMass);
    const problems = [...this.check({ ...session, id: before.session.id }, pins, packs, aliases), ...await this.checkFiles(session), ...this.validate(pins, packs, { measurements: readings })];
    if (problems.length) throw new Invalid(problems);
    const stored = await store.replaceSession(id, revision, { ...session, id: before.session.id });
    if (!stored) throw new Conflict("This session was changed somewhere else. Reload and try again.");
    for (const a of aliases) await store.putAlias(a);
    await this.putMeasurements(before.logId, readings);
    await this.tidyRecordings(before.session);
    return stored;
  }

  async delete(id: string, revision: number): Promise<void> {
    const before = await this.outside.store.session(id);
    if (!(await this.outside.store.deleteSession(id, revision))) throw new Conflict("This session was changed or deleted somewhere else. Reload and try again.");
    if (before) await this.tidyRecordings(before.session);
  }

  /** A recording goes when its session does, or after a day if its draft was never saved. */
  private async tidyRecordings(session?: Session): Promise<void> {
    const ids = (session?.sensors ?? []).flatMap((s) => (s.file ? [recordingIdOf(s.file)] : []));
    await this.outside.store.deleteUnusedRecordings(ids, new Date(this.now().getTime() - 24 * 3600 * 1000));
  }

  /** Keep a watch file. It belongs to no session until one is saved with it. */
  async addRecording(file: Uint8Array): Promise<{ id: string }> {
    const read = await this.outside.recordings.read(file);
    if (!read) throw new Invalid([{ code: "file", where: "", message: "This is not a FIT, GPX or TCX file." }]);
    const { recording } = read;
    // A MongoDB document holds 16 MB, and a day at one sample a second is 86,400.
    if (read.file.length > 15_000_000 || recording.times.length > 100_000) throw new Invalid([{ code: "file", where: "", message: "This recording is too long to store." }]);
    const id = createHash("sha256").update(read.file).digest("hex").slice(0, 16);
    await this.tidyRecordings();
    await this.outside.store.addRecording({ id, ...recording }, read.file, this.now());
    return { id };
  }

  /** A draft from a recording, or the current session with the recording added. Stores nothing, and needs no AI. */
  async draftFromRecording(id: string, timeZone: string, current?: Session, logId?: string): Promise<Draft> {
    const { store } = this.outside;
    const recording = await store.recording(id);
    if (!recording) throw new NotFound("This recording is no longer here. Add the file again.");
    const file = recordingFile(recording);
    if (current?.sensors?.some((s) => s.file === file)) throw new Conflict("This file is already in the session.");
    const owner = await store.sessionWithFile(file);
    if (owner) throw new Conflict(`This file is already saved, with the session on ${owner.session.start.slice(0, 10)}.`);
    const day = dateIn(recording.start, timeZone);
    if (current && current.start.slice(0, 10) !== day) throw new Conflict(`The file is from ${day}, but the session is on ${current.start.slice(0, 10)}. Correct the date first if they belong together.`);
    const { packs } = await this.allPacks();
    const pins = await this.pinsOf(logId, packs);
    const { session, questions } = withRecording(recording, definitionsFor(pins, packs), timeZone, current);
    return { session, questions, aliases: [], problems: this.check(session, pins, packs), unsaid: [] };
  }

  measurements = (limit?: number) => this.outside.store.measurements(limit);

  /** Single readings, such as a morning's heart rate variability. Sending one again replaces it. */
  async addMeasurements(readings: (Measurement & { unit?: string })[]): Promise<StoredMeasurement[]> {
    const { spec } = this.outside;
    const problems: Problem[] = [];
    const measurements = readings.map(({ unit, ...m }, i): Measurement => {
      try {
        return unit ? { ...m, value: parseAmount(String(m.value), m.dimension, unit, spec.dimensions) } : m;
      } catch (e) {
        problems.push({ code: "unit", where: `measurements.${i}`, message: (e as Error).message });
        return m;
      }
    });
    const { packs } = await this.allPacks();
    const pins = await this.pinsOf(undefined, packs);
    problems.push(...this.validate(pins, packs, { measurements }));
    if (problems.length) throw new Invalid(problems);
    return this.putMeasurements((await this.openLog(pins, packs)).id, measurements);
  }

  private async putMeasurements(logId: string, measurements: Measurement[]): Promise<StoredMeasurement[]> {
    const stored = measurements.map((measurement) => {
      const { at, dimension, source = "" } = measurement;
      const id = createHash("sha256").update(JSON.stringify([Date.parse(at), dimension, source])).digest("hex").slice(0, 16);
      return { id, logId, measurement };
    });
    for (const m of stored) await this.outside.store.putMeasurement(m);
    return stored;
  }

  deleteMeasurement = (id: string) => this.outside.store.deleteMeasurement(id);

  deleteAlias = (name: string) => this.outside.store.deleteAlias(name);

  /** Add a version of the user's own pack or somebody else's. It can never be changed afterwards. */
  async addPack(yaml: string): Promise<string> {
    const { packs } = await this.allPacks();
    // Validate first: only then is the text known to follow the format.
    const problems = this.outside.spec.validate(yaml, packs.map((p) => p.yaml)).filter((p) => p.code !== "duplicate_pack");
    if (problems.length) throw new Invalid(problems);
    const pack = readPack(yaml);
    const { pack: name } = pack.content;
    if (typeof name !== "string") throw new Invalid([{ code: "pack", where: "", message: "This is not a pack. A pack starts with its name, such as: pack: rowing" }]);
    if (this.shipped.some((p) => p.content.pack === name)) throw new Conflict(`${name} comes with the specification, so another pack cannot use that name.`);
    const kept = await this.outside.store.addPack(pack);
    if (kept.hash !== pack.hash) throw new Conflict(`${pack.id} is already here with other contents, and cannot change. Raise its version to add this.`);
    await this.outside.store.setPackOff(name, false);
    return pack.id;
  }

  /** Choose whether new sessions use a pack. Sessions already logged are not affected. */
  async usePack(name: string, on: boolean): Promise<void> {
    if (!(await this.allPacks()).packs.some((p) => p.content.pack === name)) throw new NotFound("There is no such pack.");
    await this.outside.store.setPackOff(name, !on);
  }

  setViews = (views: View[]): Promise<void> => this.outside.store.setViews(views);

  /** One file that another AI can read without any other context. */
  async export(): Promise<string> {
    const { packs } = await this.allPacks();
    const sessions = await this.sessions();
    const recordings: Recording[] = [];
    for (const id of new Set(sessions.flatMap((s) => s.session.sensors ?? []).flatMap((s) => (s.file ? [recordingIdOf(s.file)] : [])))) {
      const recording = await this.outside.store.recording(id);
      if (recording) recordings.push(recording);
    }
    return exportDiary({
      specVersion: SPEC_VERSION,
      logs: await this.outside.store.logs(),
      sessions,
      measurements: await this.outside.store.measurements(),
      recordings,
      plans: (await this.plans()).map((p) => p.plan),
      aliases: await this.outside.store.aliases(),
      packs: packs.map((p) => p.content),
      dimensions: this.outside.spec.dimensions,
      height: await this.outside.store.height(),
      now: this.now(),
    });
  }
}

const definitionsFor = (pins: string[], packs: FrozenPack[]) => new Definitions(pins.map((pin) => packs.find((p) => p.id === pin)!.content));

const slug = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
