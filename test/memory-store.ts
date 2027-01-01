import type { DiaryStore } from "../src/core/ports.ts";
import { recordingFile } from "../src/core/recordings.ts";
import type { Alias, FrozenPack, Log, Recording, StoredMeasurement, StoredPlan, StoredSession } from "../src/core/types.ts";
import type { View } from "../src/core/views.ts";

/** Storage for tests. It must behave like MongoStore: store.test.ts checks both. */
export function memoryStore(): DiaryStore {
  const packs = new Map<string, FrozenPack>();
  const packsOff = new Set<string>();
  let height: number | null = null;
  const sportIcons = new Map<string, string>();
  let views: View[] | null = null;
  const logs = new Map<string, Log>();
  const aliases = new Map<string, Alias>();
  let sessions: StoredSession[] = [];
  const plans = new Map<string, StoredPlan>();
  const recordings = new Map<string, { recording: Recording; addedAt: Date }>();
  const measurements = new Map<string, StoredMeasurement>();
  let next = 1;
  const key = (name: string) => name.toLowerCase().replace(/[-_\s]+/g, " ").trim();
  const copy = <T>(value: T): T => structuredClone(value);
  return {
    packs: async () => copy([...packs.values()]),
    addPack: async (pack) => {
      if (!packs.has(pack.id)) packs.set(pack.id, copy(pack));
      return copy(packs.get(pack.id)!);
    },
    packsOff: async () => [...packsOff],
    setPackOff: async (name, off) => void (off ? packsOff.add(name) : packsOff.delete(name)),
    height: async () => height,
    setHeight: async (metres) => void (height = metres),
    views: async () => copy(views),
    sportIcons: async () => Object.fromEntries(sportIcons),
    setSportIcon: async (sport, icon) => void (icon === null ? sportIcons.delete(sport) : sportIcons.set(sport, icon)),
    setViews: async (chosen) => void (views = copy(chosen)),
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
    plans: async () => copy([...plans].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, p]) => p)),
    addPlan: async (plan, at) => {
      if (plans.has(plan.plan)) return null;
      plans.set(plan.plan, copy({ revision: 1, at, plan, versions: [] }));
      return copy(plans.get(plan.plan)!);
    },
    replacePlan: async (revision, plan, at, message) => {
      const before = plans.get(plan.plan);
      if (before?.revision !== revision) return null;
      const { versions, ...last } = before;
      plans.set(plan.plan, copy({ revision: revision + 1, at, ...(message !== undefined && { message }), plan, versions: [...versions, last] }));
      return copy(plans.get(plan.plan)!);
    },
    deletePlan: async (id, revision) => plans.get(id)?.revision === revision && plans.delete(id),
    aliases: async () => copy([...aliases].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, a]) => a)),
    putAlias: async (alias) => void aliases.set(key(alias.name), copy(alias)),
    deleteAlias: async (name) => void aliases.delete(key(name)),
    addRecording: async (recording, _file, addedAt) => void (recordings.has(recording.id) || recordings.set(recording.id, copy({ recording, addedAt }))),
    recording: async (id) => copy(recordings.get(id)?.recording ?? null),
    sessionWithFile: async (file) => copy(sessions.find((s) => s.session.sensors?.some((x) => x.file === file)) ?? null),
    deleteUnusedRecordings: async (ids, addedBefore) => {
      const used = new Set(sessions.flatMap((s) => s.session.sensors ?? []).map((s) => s.file));
      for (const [id, { recording, addedAt }] of recordings) {
        if ((ids.includes(id) || addedAt < addedBefore) && !used.has(recordingFile(recording))) recordings.delete(id);
      }
    },
    measurements: async (limit) => copy([...measurements.values()].sort((a, b) => Date.parse(b.measurement.at) - Date.parse(a.measurement.at) || (a.id < b.id ? -1 : 1)).slice(0, limit)),
    putMeasurement: async (m) => void measurements.set(m.id, copy({ ...m, logId: measurements.get(m.id)?.logId ?? m.logId })),
    deleteMeasurement: async (id) => void measurements.delete(id),
  };
}
