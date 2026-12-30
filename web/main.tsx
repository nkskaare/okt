import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Entry, StoredMeasurement, StoredSession } from "../src/core/types.ts";
import type { Draft, Line } from "../src/core/interpret.ts";
import { Definitions } from "../src/core/definitions.ts";
import { formatAmount } from "../src/core/units.ts";
import { api, type Overview } from "./api.ts";
import { AmountInput, Labelled, SessionEditor } from "./Editor.tsx";
import { showDay, showSensor, showSets, title, words } from "./show.ts";
import "./style.css";

interface Open extends Draft {
  said: Line[];
  /** Set when correcting a stored session. */
  stored?: StoredSession;
}

/** State that survives a phone throwing the tab out, but not closing it. */
function useKept<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(key) ?? "") as T;
    } catch {
      return initial;
    }
  });
  useEffect(() => sessionStorage.setItem(key, JSON.stringify(value)), [key, value]);
  return [value, setValue] as const;
}

const today = () => new Intl.DateTimeFormat("sv-SE").format(new Date());

function App() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [sessions, setSessions] = useState<StoredSession[]>([]);
  const [limit, setLimit] = useState(50);
  const [text, setText] = useKept("text", "");
  const [open, setOpen] = useKept<Open | null>("open", null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  /** Run one thing at a time and show what goes wrong. */
  const run = useCallback(async (what: string, action: () => Promise<void>) => {
    setBusy(what);
    setError("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }, []);
  const reload = useCallback(async () => {
    const [o, s] = await Promise.all([api.overview(), api.sessions(limit)]);
    setOverview(o);
    setSessions(s);
  }, [limit]);
  useEffect(() => void run("Loading", reload), [run, reload]);

  const definitionsOf = useMemo(() => {
    const cache = new Map<string, Definitions>();
    return (logId?: string) => {
      const pins = overview?.logs.find((l) => l.id === logId)?.packs ?? overview?.pins ?? [];
      const key = pins.join();
      if (!cache.has(key)) cache.set(key, new Definitions(pins.map((pin) => overview!.packs.find((p) => `${p.pack}@${p.version}` === pin)!)));
      return cache.get(key)!;
    };
  }, [overview]);

  if (!overview) return <main><h1>Økt</h1><p role="status">{error || "Loading…"}</p></main>;

  const interpret = () => run("Reading", async () => {
    const said: Line[] = [...(open?.said ?? []), ...(open?.questions ?? []).map((q) => ({ from: "app" as const, text: q })), { from: "user" as const, text }];
    const draft = await api.interpret(said, open?.session, open?.stored?.logId);
    setOpen({ ...draft, aliases: [...(open?.aliases ?? []).filter((a) => !draft.aliases.some((b) => b.name === a.name)), ...draft.aliases], said, stored: open?.stored });
    setText("");
  });
  const addFile = (file: File) => run("Reading file", async () => {
    const draft = await api.addRecording(file, open?.session, open?.stored?.logId);
    setOpen(open ? { ...open, session: draft.session, problems: draft.problems, questions: [...open.questions, ...draft.questions] } : { ...draft, said: [] });
  });
  const save = () => run("Saving", async () => {
    const { session, aliases, stored } = open!;
    if (stored) await api.replace(stored.id, stored.revision, session, aliases);
    else await api.add(session, aliases);
    setOpen(null);
    await reload();
  });
  const byHand = () => setOpen({ session: { id: "draft", start: today() }, questions: [], aliases: [], problems: [], unsaid: [], said: [] });

  const composer = overview.model && (
    <Composer value={text} onChange={setText} busy={busy} onSubmit={interpret} canRecord={overview.transcriber !== null} run={run}
      placeholder={open ? (open.questions.length ? "Answer here" : "Say what to change or add") : "What did you do? “Leg extensions, 35 kilos, 10 reps, 2 sets”"}
      submit={open ? (open.questions.length ? "Answer" : "Update draft") : "Read this"} primary={!open || open.questions.length > 0} />
  );

  return (
    <main>
      <header className="top"><h1>Økt</h1><a href="/api/export" download>Export for an AI</a></header>
      {overview.changedPacks.length > 0 && (
        <p className="notice">The spec changed {overview.changedPacks.join(", ")} after you logged with it. Your diary keeps using the version it was logged with.</p>
      )}

      {open && (
        <article className="draft" aria-label="Draft">
          <h2>{open.stored ? "Correct this session" : "Check before saving"}</h2>
          {open.said.length > 0 && <blockquote>{open.said.filter((l) => l.from === "user").map((l, i) => <p key={i}>{l.text}</p>)}</blockquote>}
          {open.questions.length > 0 && <div className="questions"><h3>One more thing</h3>{open.questions.map((q) => <p key={q}>{q}</p>)}{composer}</div>}
          {open.problems.length > 0 && <ul className="problems">{open.problems.map((p, i) => <li key={i}>{p.where ? `${p.where}: ` : ""}{p.message}</li>)}</ul>}
          {open.unsaid.length > 0 && <div className="notice">These numbers are not in your words. Check them:<ul>{open.unsaid.map((u) => <li key={u}>{u}</li>)}</ul></div>}
          <SessionEditor session={open.session} aliases={open.aliases} definitions={definitionsOf(open.stored?.logId)} dimensions={overview.dimensions}
            onChange={(session) => setOpen({ ...open, session, problems: [] })} onAliases={(aliases) => setOpen({ ...open, aliases })} />
        </article>
      )}

      {!open?.questions.length && composer}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        {open ? (
          <>
            <button className={open.questions.length ? "" : "primary"} disabled={!!busy} onClick={save}>{busy === "Saving" ? "Saving…" : open.questions.length ? "Save without answering" : "Save"}</button>
            <button disabled={!!busy} onClick={() => confirm(open.stored ? "Drop your changes?" : "Throw away this draft?") && setOpen(null)}>Cancel</button>
          </>
        ) : <button className="quiet" onClick={byHand}>{overview.model ? "Fill in by hand instead" : "Add a session"}</button>}
        <FileButton busy={busy} onFile={addFile} />
      </div>

      {!open && (
        <>
          <section className="diary" aria-label="Diary">
            {sessions.length === 0 && !busy && <p className="empty">Nothing logged yet. Your sessions will show up here.</p>}
            {sessions.map((s) => (
              <SessionCard key={s.id} stored={s} definitions={definitionsOf(s.logId)} overview={overview} busy={!!busy}
                onEdit={() => { setOpen({ session: s.session, stored: s, questions: [], aliases: [], problems: [], unsaid: [], said: [] }); scrollTo(0, 0); }}
                onDelete={() => confirm("Delete this session? This cannot be undone.") && void run("Deleting", async () => { await api.remove(s.id, s.revision); await reload(); })} />
            ))}
            {sessions.length === limit && <button onClick={() => setLimit(limit + 100)}>Show older</button>}
          </section>
          <Readings overview={overview} busy={!!busy} run={run} />
          <Settings key={overview.ownPack} overview={overview} busy={!!busy} run={run} reload={reload} />
        </>
      )}
    </main>
  );
}

function Composer({ value, onChange, onSubmit, busy, canRecord, run, placeholder, submit, primary }: {
  value: string; onChange(text: string): void; onSubmit(): void; busy: string; canRecord: boolean;
  run(what: string, action: () => Promise<void>): Promise<void>; placeholder: string; submit: string; primary: boolean;
}) {
  const recorder = useRef<MediaRecorder | null>(null);
  const latest = useRef(value);
  latest.current = value;
  const [recording, setRecording] = useState(false);
  const record = async () => {
    if (recording) return recorder.current?.stop();
    await run("Starting", async () => {
      if (!navigator.mediaDevices) throw new Error("The browser only allows the microphone over HTTPS or on localhost.");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const r = new MediaRecorder(stream);
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        void run("Listening", async () => {
          const { text } = await api.transcribe(new Blob(chunks, { type: r.mimeType }));
          onChange([latest.current.trim(), text].filter(Boolean).join(" "));
        });
      };
      r.start();
      recorder.current = r;
      setRecording(true);
    });
  };
  return (
    <form className="composer" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
      <textarea aria-label="What did you do?" rows={3} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && value.trim() && !busy && onSubmit()} />
      <div className="actions">
        <button className={primary ? "primary" : ""} disabled={!value.trim() || !!busy || recording}>{busy === "Reading" ? "Reading…" : submit}</button>
        {canRecord && <button type="button" disabled={!!busy} aria-pressed={recording} onClick={() => void record()}>{recording ? "Stop" : busy === "Listening" ? "Writing it down…" : "Record"}</button>}
      </div>
    </form>
  );
}

function FileButton({ busy, onFile }: { busy: string; onFile(file: File): void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button disabled={!!busy} onClick={() => input.current!.click()}>{busy === "Reading file" ? "Reading file…" : "Add watch file"}</button>
      <input ref={input} type="file" hidden aria-label="Watch file" onChange={(e) => {
        const file = e.target.files?.[0];
        // Otherwise choosing the same file again does nothing.
        e.target.value = "";
        if (file) onFile(file);
      }} />
    </>
  );
}

/** What people measure outside a session. The server accepts any numeric dimension. */
const READINGS = ["heart_rate_variability", "heart_rate", "mass", "lactate", "glucose", "oxygen_saturation", "body_temperature"];
const NAMES: Record<string, string> = { mass: "body weight" };

function Readings({ overview: { dimensions }, busy, run }: { overview: Overview; busy: boolean; run(what: string, action: () => Promise<void>): Promise<void> }) {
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
        <div><h2>{session.sport ? title(session.sport) : "Session"}</h2><time dateTime={session.start}>{showDay(session.start)}</time></div>
        <div><button className="quiet" disabled={busy} onClick={onEdit}>Edit</button><button className="quiet" disabled={busy} onClick={onDelete}>Delete</button></div>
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

function Settings({ overview, busy, run, reload }: { overview: Overview; busy: boolean; run(what: string, action: () => Promise<void>): Promise<void>; reload(): Promise<void> }) {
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

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
