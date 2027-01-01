import { useState, type ReactNode } from "react";
import { Check, Pencil, Trash2, TriangleAlert } from "lucide-react";
import type { PlanDraft } from "../src/core/draft-plan.ts";
import type { Definitions } from "../src/core/definitions.ts";
import type { Line } from "../src/core/interpret.ts";
import { SportIcon } from "./SportIcon.tsx";
import { asId, clashes, contentsOf, dateOf, freeId, isInTurn, except as skipping, lastDate, rangeOf, repeats, sessionsOf, WEEKDAYS, withSessions, type Exception, type Occurrence, type Schedule } from "../src/core/plans.ts";
import { formatLevels, formatTarget, parseLevels, parseTarget, type Target } from "../src/core/targets.ts";
import { addDays, mondayOf } from "../src/core/time.ts";
import type { Dimensions, Effort, Field, Plan, PlanEntry, PlanExerciseEntry, PlannedSet, PlanSession, Range, Value, Weekday } from "../src/core/types.ts";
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
      <AddExercise definitions={definitions} sport={session.sport} onAdd={(exercise) => { setEntries([...entries, { exercise, sets: [{}] }]); setEditing(String(entries.length)); }} />
    </div>
  );
}

const weekday = (date: string, style: "short" | "long" = "short") => new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: style, timeZone: "UTC" });
const date = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });
/** Any Monday, for the names of weekdays. */
const MONDAY = "2024-01-01";
export const weekdayName = (w: Weekday, style: "short" | "long" = "short") => weekday(addDays(MONDAY, WEEKDAYS.indexOf(w)), style);

const exceptionText = (e: Exception) => (typeof e === "string" ? date(e) : `${date(e.from)} – ${date(e.to)}`);
/** When a session is done: "Mon, Thu, except Feb 4" or "Every 3 days from day 3". */
export function whenText(plan: Plan, session: PlanSession): string {
  const ahead = (session.except ?? []).filter((e) => rangeOf(e).to >= today());
  const skipped = ahead.length > 3 ? [...ahead.slice(0, 2).map(exceptionText), `${ahead.length - 2} more`] : ahead.map(exceptionText);
  return [rhythmText(plan, session), skipped.length && `except ${skipped.join(", ")}`].filter(Boolean).join(", ");
}
function rhythmText(plan: Plan, { weekdays, days, every, date: fixed }: PlanSession): string {
  if (weekdays) return weekdays.map((w) => weekdayName(w)).join(", ");
  if (fixed !== undefined) return date(fixed);
  if (!days) return "In turn";
  const on = (d: number) => (plan.start ? date(dateOf(plan, d)) : `day ${d}`);
  if (every) return `${every === 1 ? "Every day" : every === 7 ? "Every week" : every === 14 ? "Every other week" : `Every ${every} days`}, from ${days.map(on).join(" and ")}`;
  return days.length > 6 ? `${days.length} times, the last ${on(days.at(-1)!)}` : title(days.map(on).join(", "));
}

type When = "weekdays" | "days" | "date" | "turn";
const whenOf = (s: PlanSession): When => (s.weekdays ? "weekdays" : s.days ? "days" : s.date !== undefined ? "date" : "turn");
/** The forms a schedule can have. They exclude each other. */
function ScheduleInput({ session, onChange }: { session: PlanSession; onChange(session: PlanSession): void }) {
  const [when, setWhen] = useState<When>(isInTurn(session) && /^session(_\d+)?$/.test(session.id) ? "weekdays" : whenOf(session));
  const [text, setText] = useState<string | null>(null);
  const { weekdays = [], days = [], every, date: fixed } = session;
  const [away, setAway] = useState({ from: "", to: "" });
  const set = (schedule: Schedule) => onChange({ ...contentsOf(session), ...schedule, ...(session.except && (schedule.weekdays || schedule.every) && { except: session.except }) } as PlanSession);
  const setDays = (next: number[], again = every) => set(next.length ? { days: next, ...(again && { every: again }) } : {});
  return (
    <div className="grid gap-3" role="group" aria-label="Schedule">
      <div className={fieldGrid}>
        <Labelled label="When"><select value={when} onChange={(e) => { setWhen(e.target.value as When); setText(null); set({}); }}>
          <option value="weekdays">Every week</option><option value="days">Days in the plan</option><option value="date">On one date</option><option value="turn">In turn</option>
        </select></Labelled>
        {when === "days" && (
          <>
            <Labelled label="Days, where 1 is the first"><input inputMode="numeric" placeholder="1, 4, 8" value={text ?? days.join(", ")} onBlur={() => setText(null)}
              onChange={(e) => { setText(e.target.value); setDays([...new Set((e.target.value.match(/\d+/g) ?? []).map(Number).filter((n) => n > 0))].sort((a, b) => a - b)); }} /></Labelled>
            <Labelled label="Again every … days"><input inputMode="numeric" placeholder="Never" value={every ?? ""} disabled={!days.length} onChange={(e) => {
              const again = Number(e.target.value.replace(/\D/g, ""));
              set({ days, ...(again && { every: again }) });
            }} /></Labelled>
          </>
        )}
        {when === "date" && <Labelled label="Date"><input type="date" value={fixed ?? ""} onChange={(e) => set(e.target.value ? { date: e.target.value } : {})} /></Labelled>}
      </div>
      {when === "weekdays" && (
        <div className="flex flex-wrap gap-1.5">{WEEKDAYS.map((w) => (
          <button key={w} type="button" aria-pressed={weekdays.includes(w)} aria-label={weekdayName(w, "long")} className={cx(CHIP, weekdays.includes(w) ? "border-accent bg-accent text-on-accent" : "border-line bg-transparent text-muted")}
            onClick={() => { const next = WEEKDAYS.filter((x) => (x === w) !== weekdays.includes(x)); set(next.length ? { weekdays: next } : {}); }}>{weekdayName(w)}</button>
        ))}</div>
      )}
      {repeats(session) && (
        <div className="grid gap-2" role="group" aria-label="Skipped dates">
          {session.except && <ul className="flex flex-wrap gap-1.5">{session.except.map((e, i) => (
            <li key={i} className={cx(CHIP, "flex items-center gap-1 border border-line text-sm")}>Not {exceptionText(e)}<button type="button" className="border-transparent bg-transparent px-1 py-0" aria-label={`Do not skip ${exceptionText(e)}`} onClick={() => onChange(withKey(session, "except", session.except!.length > 1 ? session.except!.filter((x) => x !== e) : undefined))}>×</button></li>
          ))}</ul>}
          <div className={fieldGrid}>
            <Labelled label="Skip from"><input type="date" value={away.from} onChange={(e) => setAway({ ...away, from: e.target.value })} /></Labelled>
            <Labelled label="To, if more days"><input type="date" min={away.from} value={away.to} onChange={(e) => setAway({ ...away, to: e.target.value })} /></Labelled>
            <button type="button" disabled={!away.from || (!!away.to && away.to < away.from)} onClick={() => { onChange(skipping(session, away.from, away.to || away.from)); setAway({ from: "", to: "" }); }}>Skip</button>
          </div>
        </div>
      )}
      {when !== "turn" && isInTurn(session) && <p className={hint}>Until you choose a day, it is done in turn.</p>}
    </div>
  );
}

/** Hard sessions too close to each other, in any of the plans. Nothing is stopped by it. */
export function Clashes({ plans, from, to }: { plans: Plan[]; from: string; to: string }) {
  const found = clashes(plans, from, to);
  if (!found.length) return null;
  const name = ({ plan, session }: Occurrence) => `${title(session.id)}${plans.length > 1 ? ` (${words(plan.plan)})` : ""}`;
  const day = (d: string) => `${weekday(d)} ${date(d)}`;
  return (
    <div className={cx(notice, "text-sm")} role="note" aria-label="Clashes">
      <ul className="grid gap-1">{found.slice(0, 4).map(({ first, second }, i) => (
        <li key={i} className="flex items-start gap-1.5"><TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{first.date === second.date ? `Two hard sessions on ${day(first.date)}: ${name(first)} and ${name(second)}.` : `Two hard sessions in a row: ${name(first)} on ${day(first.date)} and ${name(second)} on ${day(second.date)}.`}</span></li>
      ))}</ul>
      {found.length > 4 && <p className="mt-1">And {found.length - 4} more.</p>}
    </div>
  );
}

/** A plan that is not saved. With a revision, it takes the place of the one that is. */
export interface OpenPlan extends PlanDraft {
  revision?: number;
  said: Line[];
}
export const blankPlan = (pins: string[]): OpenPlan => ({
  plan: { plan: "plan", version: "0.1", packs: pins, start: mondayOf(today()), sessions: [] }, questions: [], problems: [], unsaid: [], said: [],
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
  const [fixed] = useState(() => (isNew ? [] : plan.sessions?.map((s) => s.id) ?? []));
  const change = (next: Plan) => setOpen({ ...open, plan: next, problems: [] });
  const setSessions = (sessions: PlanSession[]) => change(withSessions(plan, sessions));
  const sessions = sessionsOf(plan);
  const taken = overview.plans.map((p) => p.plan.plan);
  const dated = sessions.some((s) => !isInTurn(s));
  const others = overview.plans.map((p) => p.plan).filter((p) => p.plan !== plan.plan);
  const say = (what: string) => run("Reading", async () => {
    const said: Line[] = [...open.said, ...questions.map((q) => ({ from: "app" as const, text: q })), { from: "user", text: what }];
    setOpen({ ...await api.interpretPlan(said, sessions.length ? plan : undefined), said });
    setText("");
    setEditing(null);
  });
  const box = isNew && overview.model && <MessageBox text={text} setText={setText} onText={say} busy={busy} run={run} canRecord={overview.transcriber !== null && canListen()} placeholder={questions.length ? "Answer here" : "Say what to change or add"} />;
  const add = () => { setSessions([...sessions, { id: freeId("session", sessions.map((s) => s.id)) }]); setEditing(sessions.length); };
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
        <Labelled label="Starts"><input type="date" value={plan.start ?? ""} onChange={(e) => change(withKey(plan, "start", e.target.value))} /></Labelled>
        <Labelled label="Ends, if it does"><input type="date" value={lastDate(plan) ?? ""} onChange={(e) => change(withKey(plan, "end", e.target.value))} /></Labelled>
      </div>
      {typeof plan.end === "number" && <p className={hint}>It lasts {plan.end % 7 === 0 ? `${plan.end / 7} ${plan.end === 7 ? "week" : "weeks"}` : `${plan.end} days`}, also if it starts another day.</p>}
      {dated && !plan.start && (
        <div className="flex flex-wrap items-center gap-2"><p className={notice}>Choose when it starts, to see it in your weeks.</p>
          <button onClick={() => change({ ...plan, start: monday })}>This week</button><button onClick={() => change({ ...plan, start: addDays(monday, 7) })}>Next week</button></div>
      )}
      <Labelled label="What it is for"><textarea rows={2} value={plan.description ?? ""} onChange={(e) => change(withKey(plan, "description", e.target.value))} /></Labelled>
      <Clashes plans={[plan, ...others]} from={plan.start && plan.start > today() ? plan.start : today()} to={addDays(plan.start && plan.start > today() ? plan.start : today(), 27)} />
      {plan.blocks ? <p>Made of {plan.blocks.map((b) => title(b)).join(", ")}, in that order. Each is a plan of its own.</p> : <section className={section} aria-label="Sessions">
        <h2>Sessions</h2>
        {!sessions.length && <p className="text-muted">None yet.</p>}
        {sessions.map((s, i) => (
          <article key={i} className="grid gap-2 border-b border-line pb-4">
            <header className={heading}>
              <div><h3 className="flex items-center gap-2"><SportIcon sport={s.sport} />{/^session(_\d+)?$/.test(s.id) ? "Session" : title(s.id)}</h3><p className={hint}>{[whenText(plan, s), planFacts(s, dimensions)].filter(Boolean).join(" · ")}</p></div>
              <div className="whitespace-nowrap text-muted">
                <IconButton icon={Trash2} size={18} label={`Remove ${title(s.id)}`} onClick={() => { setSessions(replaceAt(sessions, i, null)); setEditing(null); }} />
                {editing === i ? <IconButton icon={Check} className="text-accent" label={`Done with ${title(s.id)}`} onClick={() => setEditing(null)} /> : <IconButton icon={Pencil} size={18} label={`Edit ${title(s.id)}`} onClick={() => setEditing(i)} />}
              </div>
            </header>
            {editing === i ? (
              <PlanSessionEditor session={s} definitions={definitions} dimensions={dimensions} onChange={(next) => setSessions(replaceAt(sessions, i, next))}
                rename={fixed.includes(s.id) ? undefined : (n) => freeId(asId(n) || "session", sessions.filter((x) => x !== s).map((x) => x.id))}
                days={<ScheduleInput session={s} onChange={(next) => setSessions(replaceAt(sessions, i, next))} />} />
            ) : <>{s.notes && <em className="text-sm">{s.notes}</em>}{s.entries && <Entries<PlanExerciseEntry> entries={s.entries} definitions={definitions} dimensions={dimensions} />}</>}
          </article>
        ))}
        <button className="justify-self-start" onClick={add}>Add a session</button>
      </section>}
      {!questions.length && box}
      <div className="flex flex-wrap gap-2">
        <button className={questions.length ? undefined : primary} disabled={!!busy || (!sessions.length && !plan.blocks)} onClick={save}>{busy === "Saving" ? "Saving…" : "Save plan"}</button>
        <button disabled={!!busy} onClick={() => confirm(isNew ? "Throw away this plan?" : "Drop your changes?") && setOpen(null)}>{isNew ? "Discard" : "Cancel"}</button>
      </div>
    </main>
  );
}
