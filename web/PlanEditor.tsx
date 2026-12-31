import { useState, type ReactNode } from "react";
import { Check, Pencil, Trash2 } from "lucide-react";
import type { PlanDraft } from "../src/core/draft-plan.ts";
import type { Definitions } from "../src/core/definitions.ts";
import type { Line } from "../src/core/interpret.ts";
import { asId, dateOf, freeId } from "../src/core/plans.ts";
import { formatLevels, formatTarget, parseLevels, parseTarget, type Target } from "../src/core/targets.ts";
import { addDays, mondayOf } from "../src/core/time.ts";
import type { Dimensions, Effort, Field, Plan, PlanEntry, PlanExerciseEntry, PlannedSet, PlanSession, Range, Value } from "../src/core/types.ts";
import { dimensionOf } from "../src/core/units.ts";
import { api, type Overview } from "./api.ts";
import { AddExercise, CHIP, Labelled, replaceAt, withKey } from "./Editor.tsx";
import { IconButton } from "./IconButton.tsx";
import type { Run } from "./Logs.tsx";
import { MessageBox } from "./MessageBox.tsx";
import { planFacts, today } from "./planning.ts";
import { SIDES, title, unitName, words } from "./show.ts";
import { sportId, sportName } from "./sports.ts";
import { Entries } from "./Summary.tsx";
import { canListen } from "./voice.ts";
import { cx, error, fields as fieldGrid, heading, hint, notice, page, primary, question, quiet, section } from "./ui.ts";

type Aim = Value | Range<number | string>;
interface Shared {
  definitions: Definitions;
  dimensions: Dimensions;
}

/** A target as text: "8", "8-12", "8+" or "≤8". */
function TargetInput({ spec, value, label, definitions, dimensions, onChange }: Shared & { spec: Field; value: Aim | undefined; label: string; onChange(value: Aim | undefined): void }) {
  const [text, setText] = useState<string | null>(null);
  const dimension = dimensionOf(spec);
  const showAs = typeof spec === "object" ? spec.show_as : undefined;
  if (dimension === "label") {
    const options = typeof spec === "object" ? spec.values! : [];
    return <select aria-label={label} value={String(value ?? "")} onChange={(e) => onChange(e.target.value || undefined)}><option value="">–</option>{options.map((o) => <option key={o}>{o}</option>)}</select>;
  }
  const other = typeof value === "object" && "scale" in value ? value.scale : undefined;
  const levels = dimension === "level" ? definitions.scale(other ?? (spec as { scale: string }).scale)?.levels ?? [] : null;
  const read = (next: string): Aim => {
    if (!levels) return parseTarget(next, dimension, showAs ?? "", dimensions);
    const level = parseLevels(next, levels);
    return other ? (typeof level === "string" ? { scale: other, level } : { scale: other, ...level }) : level;
  };
  const show = () => {
    if (value === undefined) return "";
    if (typeof value === "string") return value;
    if (typeof value === "object" && "level" in value) return value.level;
    return levels ? formatLevels(value as Range<string>) : formatTarget(value as Target, dimension, showAs, dimensions).text;
  };
  const attempt = (next: string): Aim | null => {
    try {
      return read(next);
    } catch {
      return null;
    }
  };
  // What could not be read is kept as it was typed, and the server refuses to save it.
  const wrong = value !== undefined && attempt(show()) === null;
  return (
    <input aria-label={label} placeholder="–" aria-invalid={wrong} value={text ?? show()} onBlur={() => setText(null)}
      onChange={(e) => { setText(e.target.value); onChange(e.target.value.trim() ? attempt(e.target.value) ?? e.target.value : undefined); }} />
  );
}

const HEAD = "text-left text-xs font-normal whitespace-nowrap text-muted";
function ExerciseTargets({ entry, onChange, onDone, ...shared }: Shared & { entry: PlanExerciseEntry; onChange(entry: PlanExerciseEntry | null): void; onDone(): void }) {
  const { definitions, dimensions } = shared;
  const name = title(entry.exercise);
  const columns: [string, Field, string][] = [
    ...Object.entries(definitions.exercise(entry.exercise)?.fields ?? {}).map(([f, spec]): [string, Field, string] => [f, spec, title(f)]),
    ["side", { dimension: "label", values: SIDES } as Field, "Side"], ["rest", "time", "Rest after"],
  ];
  const setSets = (sets: PlannedSet[]) => onChange(sets.length ? { ...entry, sets } : null);
  return (
    <section className="grid min-w-0 grid-cols-1 gap-2 border-y border-line py-3" aria-label={name}>
      <header className="flex items-start justify-between gap-4"><h3>{name}</h3>
        <div className="whitespace-nowrap"><IconButton icon={Trash2} size={18} className="text-muted" label={`Remove ${name}`} onClick={() => onChange(null)} /><IconButton icon={Check} className="text-accent" label={`Done with ${name}`} onClick={onDone} /></div>
      </header>
      <div className="overflow-x-auto">
        <table className="-mx-1 border-separate border-spacing-1 [&_input]:w-26 [&_select]:w-auto [&_select]:min-w-22">
          <thead><tr><th />{columns.map(([f, spec, label]) => <th className={HEAD} key={f}>{label} <small>{unitName(spec, dimensions)}</small></th>)}<th /></tr></thead>
          <tbody>{entry.sets.map((set, i) => (
            <tr key={i}><th className="font-normal text-muted">{i + 1}</th>
              {columns.map(([f, spec]) => <td key={f}><TargetInput {...shared} spec={spec} value={set[f]} label={`${name}, set ${i + 1}, ${words(f)}`} onChange={(v) => setSets(replaceAt(entry.sets, i, withKey(set, f, v)))} /></td>)}
              <td><button className={quiet} aria-label={`Remove set ${i + 1} of ${name}`} onClick={() => setSets(replaceAt(entry.sets, i, null))}>×</button></td></tr>
          ))}</tbody>
        </table>
      </div>
      <p className={hint}>A range is written 8-12, at least 8 as 8+, and at most 8 as &lt;=8.</p>
      <button className={cx(quiet, "justify-self-start")} onClick={() => setSets([...entry.sets, entry.sets.at(-1)!])}>+ Same set again</button>
      <Labelled label="Notes"><input value={entry.notes ?? ""} onChange={(e) => onChange(withKey(entry, "notes", e.target.value))} /></Labelled>
    </section>
  );
}

function replaceIn(entries: PlanEntry[], [index, ...rest]: number[], next: PlanEntry | null): PlanEntry[] {
  const entry = entries[index!]!;
  if (!rest.length || !("group" in entry)) return replaceAt(entries, index!, next);
  const group = replaceIn(entry.group, rest, next);
  return replaceAt(entries, index!, group.length ? { group } : null);
}

/** Everything about a planned session but its days. */
export function PlanSessionEditor({ session, onChange, rename, days, ...shared }: Shared & {
  session: PlanSession; onChange(session: PlanSession): void;
  /** What a new name becomes as an ID. Without it the name is fixed, since logged sessions refer to it. */
  rename?(name: string): string;
  days?: ReactNode;
}) {
  const { definitions, dimensions } = shared;
  const [name, setName] = useState(/^session(_\d+)?$/.test(session.id) ? "" : title(session.id));
  const [duration, setDuration] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const set = (key: string) => (value: unknown) => onChange(withKey(session, key, value));
  const entries = session.entries ?? [];
  const setEntries = (next: PlanEntry[]) => set("entries")(next.length ? next : undefined);
  return (
    <div className="grid gap-4">
      <div className={fieldGrid}>
        {rename && <Labelled label="Name"><input value={name} placeholder="Long run" onChange={(e) => { setName(e.target.value); onChange({ ...session, id: rename(e.target.value) }); }} /></Labelled>}
        <Labelled label="Sport"><input value={session.sport === undefined ? "" : sportName(session.sport)} onChange={(e) => set("sport")(e.target.value && sportId(e.target.value.trimStart()))} /></Labelled>
        <Labelled label="Place"><input value={session.place ?? ""} onChange={(e) => set("place")(e.target.value)} /></Labelled>
        <Labelled label="Whole session min:s"><input placeholder="60:00-90:00" aria-invalid={typeof session.duration === "string"}
          value={duration ?? (session.duration === undefined ? "" : typeof session.duration === "string" ? session.duration : formatTarget(session.duration, "time", undefined, dimensions).text)} onBlur={() => setDuration(null)}
          onChange={(e) => {
            setDuration(e.target.value);
            // Here a plain number is minutes, as people say it.
            const text = e.target.value.trim();
            try {
              set("duration")(text ? parseTarget(text, "time", "min", dimensions) : undefined);
            } catch {
              set("duration")(text);
            }
          }} /></Labelled>
        <Labelled label="How hard"><select value={session.effort ?? ""} onChange={(e) => set("effort")(e.target.value ? Number(e.target.value) as Effort : undefined)}><option value="">–</option>{dimensions.effort!.steps!.map((s, i) => <option key={s} value={i + 1}>{title(s)}</option>)}</select></Labelled>
      </div>
      {days}
      <Labelled label="Notes"><textarea rows={2} value={session.notes ?? ""} onChange={(e) => set("notes")(e.target.value)} /></Labelled>
      <Entries<PlanExerciseEntry> entries={entries} {...shared} onEdit={setEditing} editor={(entry, path) => path === editing && (
        <ExerciseTargets {...shared} entry={entry} onDone={() => setEditing(null)} onChange={(next) => { setEntries(replaceIn(entries, path.split(".").map(Number), next)); if (!next) setEditing(null); }} />
      )} />
      <AddExercise definitions={definitions} onAdd={(exercise) => { setEntries([...entries, { exercise, sets: [{}] }]); setEditing(String(entries.length)); }} />
    </div>
  );
}

const weekday = (date: string, style: "short" | "long" = "short") => new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: style, timeZone: "UTC" });
/** Without a start, day 1 is taken for a Monday. */
const firstDay = (plan: Plan) => plan.start ?? mondayOf(today());
export function daysText(plan: Plan, { days }: PlanSession): string {
  if (!days) return "In turn";
  if (plan.repeat_every === 7) return days.map((d) => weekday(addDays(firstDay(plan), d - 1))).join(", ");
  if (days.length > 6) return `${days.length} times`;
  if (!plan.start) return `Day ${days.join(", ")}`;
  return days.map((d) => new Date(`${dateOf(plan, d)}T12:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" })).join(", ");
}

function DaysInput({ plan, session, onChange }: { plan: Plan; session: PlanSession; onChange(days: number[] | undefined): void }) {
  const [text, setText] = useState<string | null>(null);
  const days = session.days ?? [];
  if (plan.repeat_every === 7) {
    return (
      <div role="group" aria-label="Days"><span className="block text-xs text-muted">Days</span>
        <div className="mt-1 flex flex-wrap gap-1.5">{[1, 2, 3, 4, 5, 6, 7].map((d) => (
          <button key={d} type="button" aria-pressed={days.includes(d)} aria-label={weekday(addDays(firstDay(plan), d - 1), "long")} className={cx(CHIP, days.includes(d) ? "border-accent bg-accent text-on-accent" : "border-line bg-transparent text-muted")}
            onClick={() => { const next = days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort((a, b) => a - b); onChange(next.length ? next : undefined); }}>{weekday(addDays(firstDay(plan), d - 1))}</button>
        ))}</div>
      </div>
    );
  }
  return (
    <Labelled label="Days in the plan, or nothing to do it in turn"><input inputMode="numeric" placeholder="1, 4, 8" value={text ?? days.join(", ")} onBlur={() => setText(null)}
      onChange={(e) => { setText(e.target.value); const next = [...new Set((e.target.value.match(/\d+/g) ?? []).map(Number).filter((n) => n > 0))].sort((a, b) => a - b); onChange(next.length ? next : undefined); }} /></Labelled>
  );
}

/** A plan that is not saved. With a revision, it takes the place of the one that is. */
export interface OpenPlan extends PlanDraft {
  revision?: number;
  said: Line[];
}
export const blankPlan = (pins: string[]): OpenPlan => ({
  plan: { plan: "plan", version: "0.1", packs: pins, start: mondayOf(today()), repeat_every: 7, sessions: [] }, questions: [], problems: [], unsaid: [], said: [],
});

export function PlanReview({ open, setOpen, overview, definitions, busy, run, onSave }: {
  open: OpenPlan; setOpen(open: OpenPlan | null): void; overview: Overview; definitions: Definitions; busy: string; run: Run; onSave(plan: Plan, revision?: number): Promise<void>;
}) {
  const { plan, questions, revision } = open;
  const { dimensions } = overview;
  const isNew = revision === undefined;
  const [name, setName] = useState(/^plan(_\d+)?$/.test(plan.plan) ? "" : title(plan.plan));
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  /** Sessions that logs may refer to keep their names. */
  const [fixed] = useState(() => (isNew ? [] : plan.sessions.map((s) => s.id)));
  const change = (next: Plan) => setOpen({ ...open, plan: next, problems: [] });
  const setSessions = (sessions: PlanSession[]) => change({ ...plan, sessions });
  const taken = overview.plans.map((p) => p.plan.plan);
  const dated = plan.sessions.some((s) => s.days);
  const say = (what: string) => run("Reading", async () => {
    const said: Line[] = [...open.said, ...questions.map((q) => ({ from: "app" as const, text: q })), { from: "user", text: what }];
    setOpen({ ...await api.interpretPlan(said, plan.sessions.length ? plan : undefined), said });
    setText("");
    setEditing(null);
  });
  const box = isNew && overview.model && <MessageBox text={text} setText={setText} onText={say} busy={busy} run={run} canRecord={overview.transcriber !== null && canListen()} placeholder={questions.length ? "Answer here" : "Say what to change or add"} />;
  const add = () => { setSessions([...plan.sessions, { id: freeId("session", plan.sessions.map((s) => s.id)) }]); setEditing(plan.sessions.length); };
  const save = () => run("Saving", async () => { await onSave(plan, revision); setOpen(null); });
  const monday = mondayOf(today());
  return (
    <main className={cx(page, "grid max-w-184 grid-cols-1 gap-5")}>
      <h1>{isNew ? "New plan" : `Edit ${words(plan.plan)}`}</h1>
      {questions.length > 0 && <div className="grid gap-3 bg-panel p-4">{questions.map((q) => <p className={question} key={q}>{q}</p>)}{box}</div>}
      {open.problems.length > 0 && <ul className={cx(error, "list-disc pl-5")}>{open.problems.map((p, i) => <li key={i}>{p.where ? `${p.where}: ` : ""}{p.message}</li>)}</ul>}
      {open.unsaid.length > 0 && <details className={notice}><summary className="text-warning!">{open.unsaid.length === 1 ? "One number is" : `${open.unsaid.length} numbers are`} the AI's, not yours. Check {open.unsaid.length === 1 ? "it" : "them"}.</summary><ul className="list-disc pl-5">{open.unsaid.map((u) => <li key={u}>{u}</li>)}</ul></details>}
      <div className={fieldGrid}>
        {isNew && <Labelled label="Name"><input value={name} placeholder="Winter base" onChange={(e) => { setName(e.target.value); change({ ...plan, plan: freeId(asId(e.target.value) || "plan", taken) }); }} /></Labelled>}
        <Labelled label="Repeats"><select value={plan.repeat_every ?? ""} onChange={(e) => change(withKey(plan, "repeat_every", e.target.value ? Number(e.target.value) : undefined))}>
          <option value="7">Every week</option><option value="">No</option>{plan.repeat_every && plan.repeat_every !== 7 && <option value={plan.repeat_every}>Every {plan.repeat_every} days</option>}
        </select></Labelled>
        <Labelled label="Starts"><input type="date" value={plan.start ?? ""} onChange={(e) => change(withKey(plan, "start", e.target.value))} /></Labelled>
      </div>
      {dated && !plan.start && (
        <div className="flex flex-wrap items-center gap-2"><p className={notice}>Choose when it starts, to see it in your weeks.</p>
          <button onClick={() => change({ ...plan, start: monday })}>This week</button><button onClick={() => change({ ...plan, start: addDays(monday, 7) })}>Next week</button></div>
      )}
      <Labelled label="What it is for"><textarea rows={2} value={plan.description ?? ""} onChange={(e) => change(withKey(plan, "description", e.target.value))} /></Labelled>
      <section className={section} aria-label="Sessions">
        <h2>Sessions</h2>
        {!plan.sessions.length && <p className="text-muted">None yet.</p>}
        {plan.sessions.map((s, i) => (
          <article key={i} className="grid gap-2 border-b border-line pb-4">
            <header className={heading}>
              <div><h3>{/^session(_\d+)?$/.test(s.id) ? "Session" : title(s.id)}</h3><p className={hint}>{[daysText(plan, s), planFacts(s, dimensions)].filter(Boolean).join(" · ")}</p></div>
              <div className="whitespace-nowrap text-muted">
                <IconButton icon={Trash2} size={18} label={`Remove ${title(s.id)}`} onClick={() => { setSessions(replaceAt(plan.sessions, i, null)); setEditing(null); }} />
                {editing === i ? <IconButton icon={Check} className="text-accent" label={`Done with ${title(s.id)}`} onClick={() => setEditing(null)} /> : <IconButton icon={Pencil} size={18} label={`Edit ${title(s.id)}`} onClick={() => setEditing(i)} />}
              </div>
            </header>
            {editing === i ? (
              <PlanSessionEditor session={s} definitions={definitions} dimensions={dimensions} onChange={(next) => setSessions(replaceAt(plan.sessions, i, next))}
                rename={fixed.includes(s.id) ? undefined : (n) => freeId(asId(n) || "session", plan.sessions.filter((x) => x !== s).map((x) => x.id))}
                days={<DaysInput plan={plan} session={s} onChange={(days) => setSessions(replaceAt(plan.sessions, i, withKey(s, "days", days)))} />} />
            ) : <>{s.notes && <em className="text-sm">{s.notes}</em>}{s.entries && <Entries<PlanExerciseEntry> entries={s.entries} definitions={definitions} dimensions={dimensions} />}</>}
          </article>
        ))}
        <button className="justify-self-start" onClick={add}>Add a session</button>
      </section>
      {!questions.length && box}
      <div className="flex flex-wrap gap-2">
        <button className={questions.length ? undefined : primary} disabled={!!busy || !plan.sessions.length} onClick={save}>{busy === "Saving" ? "Saving…" : "Save plan"}</button>
        <button disabled={!!busy} onClick={() => confirm(isNew ? "Throw away this plan?" : "Drop your changes?") && setOpen(null)}>{isNew ? "Discard" : "Cancel"}</button>
      </div>
    </main>
  );
}
