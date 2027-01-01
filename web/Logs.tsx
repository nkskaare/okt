import { useCallback, useEffect, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import type { StoredMeasurement, StoredSession } from "../src/core/types.ts";
import type { Definitions } from "../src/core/definitions.ts";
import { SportIcon } from "./SportIcon.tsx";
import { api, type Overview } from "./api.ts";
import { AmountInput, Labelled } from "./Editor.tsx";
import { dimensionName, showDay } from "./show.ts";
import { Entries, Facts } from "./Summary.tsx";
import { IconButton } from "./IconButton.tsx";
import { sportName } from "./sports.ts";
import { cx, fields, heading, notice, page } from "./ui.ts";

export type Run = (what: string, action: () => Promise<void>) => Promise<void>;

export function Logs({ overview, definitionsOf, busy, run, onEdit, onReading }: {
  onReading(): Promise<void>; overview: Overview; definitionsOf(logId?: string): Definitions; busy: boolean; run: Run; onEdit(stored: StoredSession): void;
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
      <Readings overview={overview} busy={busy} run={run} onChanged={onReading} />
    </main>
  );
}

/** What people measure outside a session. The server accepts any numeric dimension. */
const READINGS = ["heart_rate_variability", "heart_rate", "body_mass", "lactate", "glucose", "oxygen_saturation", "body_temperature"];

function Readings({ overview: { dimensions }, busy, run, onChanged }: { overview: Overview; busy: boolean; run: Run; onChanged(): Promise<void> }) {
  const [readings, setReadings] = useState<StoredMeasurement[]>([]);
  const [dimension, setDimension] = useState(READINGS[0]!);
  const [value, setValue] = useState<number>();
  const reload = useCallback(async () => setReadings(await api.measurements()), []);
  useEffect(() => void run("Loading", reload), [run, reload]);
  const name = (d: string) => dimensionName(d);
  const unit = Object.keys(dimensions[dimension]?.units ?? {})[0] ?? "";
  return (
    <details className="grid gap-3 border-t border-line py-3">
      <summary>Readings, such as morning heart rate variability</summary>
      <form className={cx(fields, "mt-2")} onSubmit={(e) => { e.preventDefault(); void run("Saving", async () => {
        await api.addMeasurement({ at: new Date().toISOString(), dimension, value: value! });
        setValue(undefined);
        await Promise.all([reload(), onChanged()]);
      }); }}>
        <Labelled label="What"><select value={dimension} onChange={(e) => { setDimension(e.target.value); setValue(undefined); }}>{READINGS.map((d) => <option key={d} value={d}>{name(d)}</option>)}</select></Labelled>
        <Labelled label={`Now, in ${unit}`}><AmountInput key={`${dimension} ${readings.length}`} label="Value" value={value} dimension={dimension} dimensions={dimensions} onChange={setValue} /></Labelled>
        <button disabled={busy || typeof value !== "number"}>Add reading</button>
      </form>
      <ul>{readings.map(({ id, measurement: m }) => (
        <li key={id} className="flex items-center justify-between gap-3"><span>{name(m.dimension)} <strong>{m.value} {Object.keys(dimensions[m.dimension]?.units ?? {})[0]}</strong>, {new Date(m.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</span>
          <IconButton icon={Trash2} size={18} className="text-muted" label={`Delete ${name(m.dimension)}`} disabled={busy} onClick={() => void run("Deleting", async () => { await api.deleteMeasurement(id); await Promise.all([reload(), onChanged()]); })} /></li>
      ))}</ul>
    </details>
  );
}

export function SessionCard({ stored, definitions, overview, busy, onEdit, onDelete }: {
  stored: StoredSession; definitions: Definitions; overview: Overview; busy: boolean; onEdit(): void; onDelete(): void;
}) {
  const { session } = stored;
  const { dimensions } = overview;
  return (
    <article className="border-t border-line py-4">
      <header className={heading}>
        <div><h2 className="flex items-center gap-2"><SportIcon sport={session.sport} size={22} /><a href={`#session/${stored.id}`}>{session.sport ? sportName(session.sport) : "Session"}</a></h2><time className="block text-sm text-muted" dateTime={session.start}>{showDay(session.start)}</time></div>
        <div className="whitespace-nowrap text-muted"><IconButton icon={Pencil} size={18} label="Edit" disabled={busy} onClick={onEdit} /><IconButton icon={Trash2} size={18} label="Delete" disabled={busy} onClick={onDelete} /></div>
      </header>
      <Facts session={session} dimensions={dimensions} />
      {session.entries && <div className="mt-2"><Entries entries={session.entries} definitions={definitions} dimensions={dimensions} /></div>}
    </article>
  );
}
