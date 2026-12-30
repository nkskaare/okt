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
import { cx, fields, heading, hint, notice, page, quiet, tag } from "./ui.ts";

export type Run = (what: string, action: () => Promise<void>) => Promise<void>;

export function Logs({ overview, definitionsOf, busy, run, onEdit }: {
  overview: Overview; definitionsOf(logId?: string): Definitions; busy: boolean; run: Run; onEdit(stored: StoredSession): void;
}) {
  const [sessions, setSessions] = useState<StoredSession[] | null>(null);
  const [limit, setLimit] = useState(50);
  const reload = useCallback(async () => setSessions(await api.sessions(limit)), [limit]);
  useEffect(() => void run("Loading", reload), [run, reload]);
  return (
    <main className={cx(page, "max-w-184")}>
      <div className={heading}><h1>Logs</h1><a href="/api/export" download>Export for an AI</a></div>
      {overview.changedPacks.length > 0 && (
        <p className={notice}>The spec changed {overview.changedPacks.join(", ")} after you logged with it. Your diary keeps using the version it was logged with.</p>
      )}
      <section className="mt-4" aria-label="Diary">
        {sessions?.length === 0 && <p className="py-8 text-muted">Nothing logged yet.</p>}
        {sessions?.map((s) => (
          <SessionCard key={s.id} stored={s} definitions={definitionsOf(s.logId)} overview={overview} busy={busy} onEdit={() => onEdit(s)}
            onDelete={() => confirm("Delete this session? This cannot be undone.") && void run("Deleting", async () => { await api.remove(s.id, s.revision); await reload(); })} />
        ))}
        {sessions?.length === limit && <button onClick={() => setLimit(limit + 100)}>Show older</button>}
      </section>
      <Readings overview={overview} busy={busy} run={run} />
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
    <details className="grid gap-3 border-t border-line py-3">
      <summary>Readings, such as morning heart rate variability</summary>
      <form className={cx(fields, "mt-2")} onSubmit={(e) => { e.preventDefault(); void run("Saving", async () => {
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
          {" "}<button className={quiet} disabled={busy} onClick={() => void run("Deleting", async () => { await api.deleteMeasurement(id); await reload(); })}>Delete</button></li>
      ))}</ul>
    </details>
  );
}

const ENTRIES = "grid gap-1.5";

export function SessionCard({ stored, definitions, overview, busy, onEdit, onDelete }: {
  stored: StoredSession; definitions: Definitions; overview: Overview; busy: boolean; onEdit(): void; onDelete(): void;
}) {
  const { session } = stored;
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
    if ("group" in entry) return <li key={key} className="grid justify-items-start gap-2 border-l-2 border-muted pl-3"><span className={tag}>Superset</span><ul className={ENTRIES}>{entry.group.map(show)}</ul></li>;
    const more = [entry.effort !== undefined && `effort ${entry.effort}`, entry.rest !== undefined && `rest ${formatAmount(entry.rest, "time", undefined, dimensions).text}`].filter(Boolean);
    return (
      <li key={key}>
        <strong>{title(entry.exercise)}</strong>{entry.tags?.map((t) => <span className={cx(tag, "ml-2")} key={t}>{t}</span>)}
        <span className="flex flex-wrap gap-x-4">{showSets(entry.sets, definitions.exercise(entry.exercise), dimensions).map((line, i) => line && <span key={i}>{line}</span>)}</span>
        {more.length > 0 && <small className="block">{more.join(" · ")}</small>}
        {entry.notes && <em className="block text-sm">{entry.notes}</em>}
      </li>
    );
  };
  return (
    <article className="border-t border-line py-4">
      <header className={heading}>
        <div><h2><a href={`#session/${stored.id}`}>{session.sport ? sportName(session.sport) : "Session"}</a></h2><time className="block text-sm text-muted" dateTime={session.start}>{showDay(session.start)}</time></div>
        <div className="whitespace-nowrap text-muted"><IconButton icon={Pencil} size={18} label="Edit" disabled={busy} onClick={onEdit} /><IconButton icon={Trash2} size={18} label="Delete" disabled={busy} onClick={onDelete} /></div>
      </header>
      {facts.length > 0 && <p className={hint}>{facts.join(" · ")}</p>}
      {session.entries && <ul className={cx(ENTRIES, "mt-2")}>{session.entries.map(show)}</ul>}
      {session.notes && <em className="block text-sm">{session.notes}</em>}
    </article>
  );
}
