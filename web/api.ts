import type { Alias, Dimensions, Log, Pack, Session, StoredSession } from "../src/core/types.ts";
import type { Draft, Line } from "../src/core/interpret.ts";

export interface Overview {
  packs: Pack[];
  ownPack: string | null;
  pins: string[];
  logs: Log[];
  aliases: Alias[];
  dimensions: Dimensions;
  model: string | null;
  transcriber: string | null;
  changedPacks: string[];
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      ...(body instanceof Blob ? { body, headers: { "content-type": body.type || "audio/webm" } }
        : body !== undefined && { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
    });
  } catch {
    throw new Error("Could not reach the server.");
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? `The server answered ${response.status}.`);
  return data as T;
}

const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

export const api = {
  overview: () => call<Overview>("GET", "/overview"),
  sessions: (limit: number) => call<StoredSession[]>("GET", `/sessions?limit=${limit}`),
  interpret: (said: Line[], current?: Session, logId?: string) => call<Draft>("POST", "/interpret", { said, timeZone, current, logId }),
  transcribe: (audio: Blob) => call<{ text: string }>("POST", "/transcribe", audio),
  add: (session: Session, aliases: Alias[]) => call<StoredSession>("POST", "/sessions", { session, aliases }),
  replace: (id: string, revision: number, session: Session, aliases: Alias[]) => call<StoredSession>("PUT", `/sessions/${id}`, { session, revision, aliases }),
  remove: (id: string, revision: number) => call<void>("DELETE", `/sessions/${id}?revision=${revision}`),
  publishPack: (yaml: string) => call<{ id: string }>("POST", "/packs", { yaml }),
  deleteAlias: (name: string) => call<void>("DELETE", `/aliases/${encodeURIComponent(name)}`),
};
