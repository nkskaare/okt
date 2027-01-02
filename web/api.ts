import type { Alias, Dimensions, Log, Measurement, Pack, Plan, PlanVersion, Session, StoredMeasurement, StoredPlan, StoredSession } from "../src/core/types.ts";
import type { Analytics, Curve } from "../src/core/analytics.ts";
import type { Brief } from "../src/core/plans.ts";
import type { Focus, Slice, View } from "../src/core/views.ts";
import type { Draft, Line } from "../src/core/interpret.ts";
import type { PlanDraft } from "../src/core/draft-plan.ts";

export interface Overview {
  packs: Pack[];
  ownPack: string | null;
  /** The newest version of each pack. */
  latest: Pack[];
  pins: string[];
  packsOff: string[];
  /** Metres. */
  height: number | null;
  /** What Analytics shows. Null until something is chosen. */
  views: View[] | null;
  /** Icons the user chose, by sport. */
  sportIcons: Record<string, string>;
  /** The latest body weight. */
  bodyMass: Measurement | null;
  logs: Log[];
  plans: StoredPlan[];
  aliases: Alias[];
  dimensions: Dimensions;
  model: string | null;
  transcriber: string | null;
  changedPacks: string[];
}

/** The server did not answer: it is off, asleep, or the phone has no connection. */
export class Offline extends Error {
  constructor() {
    super("No contact with the server. Check that the computer is awake and your phone is online.");
  }
}

/** Whether the server answers, within a few seconds. */
export const reachable = () => fetch("/api/health", { cache: "no-store", signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false);

/** Gives up on slow work once the server is gone. A sleeping computer does not close the connection. */
export function whileReachable<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setInterval>;
  let misses = 0;
  const gone = new Promise<never>((_, reject) => {
    timer = setInterval(async () => {
      misses = (await reachable()) ? 0 : misses + 1;
      if (misses >= 2) reject(new Offline());
    }, 10_000);
  });
  return Promise.race([work, gone]).finally(() => clearInterval(timer));
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      // Reading is quick. A sleeping computer would otherwise be waited for a minute or more.
      ...(method === "GET" && { signal: AbortSignal.timeout(20_000) }),
      ...(body instanceof Blob ? { body, headers: { "content-type": body.type } }
        : body !== undefined && { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
    });
  } catch {
    throw new Offline();
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  // The app always answers in JSON. Anything else is from a proxy in front of it, such as Tailscale.
  if ([502, 503, 504].includes(response.status) && !data?.error) throw new Offline();
  if (!response.ok) throw new Error(data?.error ?? `The server answered ${response.status}.`);
  return data as T;
}

export const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

export const api = {
  overview: () => call<Overview>("GET", "/overview"),
  sessions: (limit: number) => call<StoredSession[]>("GET", `/sessions?limit=${limit}`),
  /** Every session, in short. */
  briefs: () => call<Brief[]>("GET", "/calendar"),
  session: (id: string) => call<{ stored: StoredSession; yaml: string; curves: Curve[] }>("GET", `/sessions/${encodeURIComponent(id)}`),
  analytics: ({ period, bucket, sports }: Slice, focus: Focus | null) => call<Analytics>("GET", `/analytics?${new URLSearchParams([
    ["timeZone", timeZone], ...Object.entries(typeof period === "string" ? { period } : period), ...(bucket ? [["bucket", bucket]] : []), ...sports.map((s) => ["sport", s]), ...Object.entries(focus ?? {}),
  ])}`),
  interpret: (said: Line[], current?: Session, logId?: string) => call<Draft>("POST", "/interpret", { said, timeZone, current, logId }),
  speechProblem: () => call<{ problem: string | null }>("GET", "/transcribe"),
  transcribe: (audio: Blob) => call<{ text: string }>("POST", "/transcribe", audio.type ? audio : new Blob([audio], { type: "audio/webm" })),
  /** Stores the file, and gives a draft with it: a new one, or the current session. */
  addRecording: async (file: File, current?: Session, logId?: string) => {
    const { id } = await call<{ id: string }>("POST", "/recordings", new Blob([file], { type: "application/octet-stream" }));
    return call<Draft>("POST", `/recordings/${id}/draft`, { timeZone, current, logId });
  },
  exported: async () => {
    const response = await fetch("/api/export").catch(() => { throw new Offline(); });
    if (!response.ok) throw new Error(`The server answered ${response.status}.`);
    const name = /filename="(.+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "training-diary.md";
    return new File([await response.blob()], name, { type: "text/markdown" });
  },
  measurements: () => call<StoredMeasurement[]>("GET", "/measurements?limit=10"),
  addMeasurement: (measurement: Measurement) => call<StoredMeasurement[]>("POST", "/measurements", { measurements: [measurement] }),
  deleteMeasurement: (id: string) => call<void>("DELETE", `/measurements/${id}`),
  add: (session: Session, aliases: Alias[], bodyMass?: number) => call<StoredSession>("POST", "/sessions", { session, aliases, bodyMass }),
  replace: (id: string, revision: number, session: Session, aliases: Alias[], bodyMass?: number) => call<StoredSession>("PUT", `/sessions/${id}`, { session, revision, aliases, bodyMass }),
  remove: (id: string, revision: number) => call<void>("DELETE", `/sessions/${id}?revision=${revision}`),
  /** Words to a new plan, or to changes in one that is saved. Stores nothing. */
  interpretPlan: (said: Line[], current?: Plan, saved = false) => call<PlanDraft>("POST", "/plans/interpret", { said, timeZone, current, saved }),
  readPlan: (yaml: string) => call<Plan>("POST", "/plans/read", { yaml }),
  addPlan: (plan: Plan) => call<StoredPlan>("POST", "/plans", { plan }),
  replacePlan: (revision: number, plan: Plan, message?: string) => call<StoredPlan>("PUT", `/plans/${plan.plan}`, { plan, revision, message: message?.slice(0, 500) }),
  planVersions: (id: string) => call<PlanVersion[]>("GET", `/plans/${id}/versions`),
  deletePlan: (id: string, revision: number) => call<void>("DELETE", `/plans/${id}?revision=${revision}`),
  addPack: (yaml: string) => call<{ id: string }>("POST", "/packs", { yaml }),
  usePack: (name: string, on: boolean) => call<void>("PUT", `/packs/${encodeURIComponent(name)}`, { on }),
  setHeight: (height: number | null) => call<void>("PUT", "/height", { height }),
  setSportIcon: (sport: string, icon: string | null) => call<void>("PUT", "/sport-icons", { sport, icon }),
  setViews: (views: View[]) => call<void>("PUT", "/views", { views }),
  deleteAlias: (name: string) => call<void>("DELETE", `/aliases/${encodeURIComponent(name)}`),
};
