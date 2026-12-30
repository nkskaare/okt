import { useCallback, useEffect, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import type { Entry, StoredMeasurement, StoredSession } from "../src/core/types.ts";
import type { Definitions } from "../src/core/definitions.ts";
import { formatAmount } from "../src/core/units.ts";
import { api, type Overview } from "./api.ts";
import { AmountInput, Labelled } from "./Editor.tsx";
import { showDay, showSensor, showSets, title, words } from "./show.ts";
import { IconButton } from "./IconButton.tsx";
import { sportName } from "./sports.ts";
import { ThemePicker } from "./ThemePicker.tsx";

export type Run = (what: string, action: () => Promise<void>) => Promise<void>;

export function Logs({ overview, definitionsOf, busy, run, onEdit, reloadOverview }: {
  overview: Overview; definitionsOf(logId?: string): Definitions; busy: boolean; run: Run; onEdit(stored: StoredSession): void; reloadOverview(): Promise<void>;
}) {
  const [sessions, setSessions] = useState<StoredSession[] | null>(null);
  const [limit, setLimit] = useState(50);
  const reload = useCallback(async () => setSessions(await api.sessions(limit)), [limit]);
  useEffect(() => void run("Loading", reload), [run, reload]);
  return (
    <main>
      <div className="heading"><h1>Logs</h1><a href="/api/export" download>Export for an AI</a></div>
      {overview.changedPacks.length > 0 && (
        <p className="notice">The spec changed {overview.changedPacks.join(", ")} after you logged with it. Your diary keeps using the version it was logged with.</p>
      )}
      <section className="diary" aria-label="Diary">
        {sessions?.length === 0 && <p className="empty">Nothing logged yet.</p>}
        {sessions?.map((s) => (
          <SessionCard key={s.id} stored={s} definitions={definitionsOf(s.logId)} overview={overview} busy={busy} onEdit={() => onEdit(s)}
            onDelete={() => confirm("Delete this session? This cannot be undone.") && void run("Deleting", async () => { await api.remove(s.id, s.revision); await reload(); })} />
        ))}
        {sessions?.length === limit && <button onClick={() => setLimit(limit + 100)}>Show older</button>}
      </section>
      <Readings overview={overview} busy={busy} run={run} />
      <ThemePicker />
      <Settings key={overview.ownPack} overview={overview} busy={busy} run={run} reload={reloadOverview} />
    </main>
  );
}

/** What people measure outside a session. The server accepts any numeric dimension. */
const READINGS = ["heart_rate_variability", "heart_rate", "mass", "lactate", "glucose", "oxygen_saturation", "body_temperature"];
const NAMES: Record<string, string> = { mass: "body weight" };

function Readings({ overview: { dimensions }, busy, run }: { overview: Overview; busy: boolean; run: Run }) {
  const [readings, setReadings] = useState<StoredMeasurement[]>([]);
  const [dimension, setDimension] = useState(READINGS[0]!);
  const [value, setValue] = useState<number>();
  const reload = useCallback(async () => setReadings(await api.measurements()), []);
  useEffect(() => void run("Loading", reload), [run, reload]);
  const name = (d: string) => NAMES[d] ?? words(d);
  const unit = Object.keys(dimensions[dimension]?.units ?? {})[0] ?? "";
  return (
    <details className="settings">
      <summary>Readings, such as morning heart rate variability</summary>
      <form className="fields" onSubmit={(e) => { e.preventDefault(); void run("Saving", async () => {
        await api.addMeasurement({ at: new Date().toISOString(), dimension, value: value! });
        setValue(undefined);
        await reload();
      }); }}>
        <Labelled label="What"><select value={dimension} onChange={(e) => { setDimension(e.target.value); setValue(undefined); }}>{READINGS.map((d) => <option key={d} value={d}>{name(d)}</option>)}</select></Labelled>
        <Labelled label={`Now, in ${unit}`}><AmountInput key={`${dimension} ${readings.length}`} label="Value" value={value} dimension={dimension} dimensions={dimensions} onChange={setValue} /></Labelled>
        <button disabled={busy || typeof value !== "number"}>Add reading</button>
      </form>
      <ul>{readings.map(({ id, measurement: m }) => (
        <li key={id}>{name(m.dimension)} <strong>{m.value} {Object.keys(dimensions[m.dimension]?.units ?? {})[0]}</strong>, {new Date(m.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
          {" "}<button className="quiet" disabled={busy} onClick={() => void run("Deleting", async () => { await api.deleteMeasurement(id); await reload(); })}>Delete</button></li>
      ))}</ul>
    </details>
  );
}

function SessionCard({ stored: { session }, definitions, overview, busy, onEdit, onDelete }: {
  stored: StoredSession; definitions: Definitions; overview: Overview; busy: boolean; onEdit(): void; onDelete(): void;
}) {
  const { dimensions } = overview;
  const facts = [
    session.place,
    session.duration !== undefined && formatAmount(session.duration, "time", undefined, dimensions).text,
    session.effort !== undefined && `effort ${session.effort}`,
    session.body_mass !== undefined && `${session.body_mass} kg`,
    ...(session.sensors ?? []).map((s) => showSensor(s, dimensions)),
    session.sensors?.some((s) => s.file) && "watch file",
  ].filter(Boolean);
  const show = (entry: Entry, key: number) => {
    if ("group" in entry) return <li key={key} className="group"><span className="tag">Superset</span><ul>{entry.group.map(show)}</ul></li>;
    const more = [entry.effort !== undefined && `effort ${entry.effort}`, entry.rest !== undefined && `rest ${formatAmount(entry.rest, "time", undefined, dimensions).text}`].filter(Boolean);
    return (
      <li key={key}>
        <strong>{title(entry.exercise)}</strong>{entry.tags?.map((t) => <span className="tag" key={t}>{t}</span>)}
        <span className="sets-text">{showSets(entry.sets, definitions.exercise(entry.exercise), dimensions).map((line, i) => line && <span key={i}>{line}</span>)}</span>
        {more.length > 0 && <small>{more.join(" · ")}</small>}
        {entry.notes && <em>{entry.notes}</em>}
      </li>
    );
  };
  return (
    <article className="session">
      <header>
        <div><h2>{session.sport ? sportName(session.sport) : "Session"}</h2><time dateTime={session.start}>{showDay(session.start)}</time></div>
        <div><IconButton icon={Pencil} size={18} label="Edit" disabled={busy} onClick={onEdit} /><IconButton icon={Trash2} size={18} label="Delete" disabled={busy} onClick={onDelete} /></div>
      </header>
      {facts.length > 0 && <p className="facts">{facts.join(" · ")}</p>}
      {session.entries && <ul>{session.entries.map(show)}</ul>}
      {session.notes && <em>{session.notes}</em>}
    </article>
  );
}

const STARTER = `# Your own exercises and scales. A published version never changes:
# to change something, raise the version.
pack: my
version: "0.1"
scales:
  my_gym:
    levels: [green, blue, red, black]   # easiest to hardest
exercises:
  box_jump:
    description: Jump with both feet onto a box.
    fields: {reps: count, box_height: {dimension: length, show_as: cm}}
`;

function Settings({ overview, busy, run, reload }: { overview: Overview; busy: boolean; run: Run; reload(): Promise<void> }) {
  const [yaml, setYaml] = useState(overview.ownPack ?? STARTER);
  return (
    <details className="settings">
      <summary>Your own exercises and settings</summary>
      <h3>Your pack</h3>
      <p>Define exercises, or your gym's colours. After publishing, a new version applies to new sessions only.</p>
      <textarea aria-label="Your pack" className="code" rows={16} spellCheck={false} value={yaml} onChange={(e) => setYaml(e.target.value)} />
      <button disabled={busy || yaml === overview.ownPack} onClick={() => void run("Publishing", async () => { await api.publishPack(yaml); await reload(); })}>Publish</button>
      {overview.aliases.length > 0 && <h3>Names it remembers</h3>}
      <ul>{overview.aliases.map((a) => (
        <li key={a.name}>“{a.name}” means {words(a.exercise)} <button className="quiet" disabled={busy} onClick={() => void run("Deleting", async () => { await api.deleteAlias(a.name); await reload(); })}>Forget</button></li>
      ))}</ul>
      <h3>This server</h3>
      <p>AI model: {overview.model ?? "none"}. Speech to text: {overview.transcriber ?? "none, so use your keyboard's dictation"}. Packs: {overview.pins.join(", ")}.</p>
      <p><a href="https://github.com/nkskaare/okt">Source code</a>, under the AGPL-3.0 licence.</p>
    </details>
  );
}
