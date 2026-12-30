import type { DiaryStore } from "../src/core/ports.ts";
import type { Alias, FrozenPack, Log, StoredSession } from "../src/core/types.ts";

/** Storage for tests. It must behave like MongoStore: store.test.ts checks both. */
export function memoryStore(): DiaryStore {
  const packs = new Map<string, FrozenPack>();
  const logs = new Map<string, Log>();
  const aliases = new Map<string, Alias>();
  let sessions: StoredSession[] = [];
  let next = 1;
  const key = (name: string) => name.toLowerCase().replace(/[-_\s]+/g, " ").trim();
  const copy = <T>(value: T): T => structuredClone(value);
  return {
    packs: async () => copy([...packs.values()]),
    addPack: async (pack) => {
      if (!packs.has(pack.id)) packs.set(pack.id, copy(pack));
      return copy(packs.get(pack.id)!);
    },
    logs: async () => copy([...logs.values()]),
    addLog: async (log) => void (logs.has(log.id) || logs.set(log.id, copy(log))),
    sessions: async (limit) => copy([...sessions].sort((a, b) => Date.parse(b.session.start) - Date.parse(a.session.start) || Number(b.id) - Number(a.id)).slice(0, limit)),
    session: async (id) => copy(sessions.find((s) => s.id === id) ?? null),
    addSession: async (logId, session) => {
      if (sessions.some((s) => s.logId === logId && s.session.id === session.id)) return null;
      const stored = copy({ id: String(next++), logId, revision: 1, session });
      sessions.push(stored);
      return copy(stored);
    },
    replaceSession: async (id, revision, session) => {
      const found = sessions.find((s) => s.id === id && s.revision === revision);
      if (!found) return null;
      Object.assign(found, { revision: revision + 1, session: copy(session) });
      return copy(found);
    },
    deleteSession: async (id, revision) => {
      const before = sessions.length;
      sessions = sessions.filter((s) => s.id !== id || s.revision !== revision);
      return sessions.length < before;
    },
    aliases: async () => copy([...aliases].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, a]) => a)),
    putAlias: async (alias) => void aliases.set(key(alias.name), copy(alias)),
    deleteAlias: async (name) => void aliases.delete(key(name)),
  };
}
