import { useEffect, useState, type ReactNode } from "react";
import { CalendarClock, ChevronRight, Flag, FlagTriangleRight, Pencil, Trash2, Trophy } from "lucide-react";
import type { Definitions } from "../src/core/definitions.ts";
import { diffLines } from "../src/core/diff.ts";
import { flatPlanned } from "../src/core/planned.ts";
import { dateOf, endPlan, lastDate, repeats, sessionsOf, summaryOf } from "../src/core/plans.ts";
import { formatTarget } from "../src/core/targets.ts";
import { daysBetween } from "../src/core/time.ts";
import type { Dimensions, Goal, Plan, PlanSession, PlanVersion, StoredPlan } from "../src/core/types.ts";
import { toYaml } from "../src/core/yaml.ts";
import { api, type Overview } from "./api.ts";
import { IconButton } from "./IconButton.tsx";
import type { Run } from "./Logs.tsx";
import { whenText } from "./PlanEditor.tsx";
import { day, planFacts, today } from "./planning.ts";
import { dimensionName, showSets, title } from "./show.ts";
import { SportIcon } from "./SportIcon.tsx";
import { cx, error, hint, quiet, tag } from "./ui.ts";

export type Save = (stored: StoredPlan, what: string, change: (plan: Plan) => Plan, message?: string) => Promise<void>;

function showGoal(goal: Goal, plan: Plan, definitions: Definitions, dimensions: Dimensions): string {
  const what = goal.exercise !== undefined ? `${title(goal.exercise)}, ${showSets([goal.target], definitions.exercise(goal.exercise), dimensions).join("")}`
    : (({ text, unit }) => `${dimensionName(goal.dimension)} ${text} ${unit}`.trim())(formatTarget(goal.target, goal.dimension, undefined, dimensions));
  const by = goal.date ?? (goal.day !== undefined && plan.start ? dateOf(plan, goal.day) : undefined);
  return [goal.description, what, by ? `by ${day(by)}` : goal.day !== undefined && `by day ${goal.day}`].filter(Boolean).join(" · ");
}

const DIFF = { "+": "text-accent", "-": "text-error", " ": "text-muted" };
/** Every version that was saved, newest first, with what each one changed. Going back to one saves it as the newest. */
function Versions({ stored, save, busy, run }: { busy: string; run: Run; stored: StoredPlan; save: Save }) {
  const { plan, revision } = stored;
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState<PlanVersion[]>([]);
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (open) void run("Loading", async () => setAll(await api.planVersions(plan.plan)));
  }, [open, revision]);
  const when = (at: string) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>History</summary>
      <ol className="mt-2" aria-label={`History of ${title(plan.plan)}`}>{all.map((v, i) => {
        const before = all[i - 1];
        const message = v.message ?? (before ? summaryOf(before.plan, v.plan) : "Plan added");
        const latest = i === all.length - 1;
        return (
          <li key={v.revision} className="relative pb-3 pl-6 before:absolute before:top-3 before:bottom-[-0.75rem] before:left-[5px] before:w-px before:bg-line last:before:hidden">
            <span className={cx("absolute top-1.5 left-0 size-[11px] rounded-full border-2 border-accent", latest ? "bg-accent" : "bg-background")} aria-hidden="true" />
            <button className="block w-full border-transparent bg-transparent p-0 text-left" aria-expanded={shown === v.revision} onClick={() => setShown(shown === v.revision ? null : v.revision)}>
              <span className="block wrap-anywhere">{message}</span>
              <span className={cx(hint, "flex items-center gap-2")}><span className="font-mono text-accent">#{v.revision}</span>{when(v.at)}{latest && <span className={tag}>now</span>}</span>
            </button>
            {shown === v.revision && (
              <div className="mt-2 grid grid-cols-1 gap-2">
                <pre className="overflow-x-auto bg-panel p-3 text-xs">{before ? diffLines(toYaml(before.plan), toYaml(v.plan)).map(({ kind, text }, j) => (
                  <span key={j} className={cx("block", kind ? DIFF[kind] : "text-muted")}>{kind ? `${kind} ${text}` : "…"}</span>
                )) : toYaml(v.plan)}</pre>
                {!latest && <button className="justify-self-start" disabled={!!busy} onClick={() => void save(stored, `${title(plan.plan)} is as it was in #${v.revision}.`, () => v.plan, `Back to #${v.revision}: ${message}`)}>Go back to this</button>}
              </div>
            )}
          </li>
        );
      }).reverse()}</ol>
    </details>
  );
}

/** When it starts and ends, how far it has come, and when the goals are to be reached. */
function Course({ plan, end, onEnd }: { plan: Plan; end: string | null; onEnd: ReactNode }) {
  const now = today();
  const start = plan.start;
  if (!start) return <p className={cx(hint, "flex items-center gap-1.5")}><CalendarClock size={16} aria-hidden="true" />Not started{typeof plan.end === "number" && `. It lasts ${plan.end} days`}</p>;
  const length = end ? Math.max(1, daysBetween(start, end)) : null;
  const at = (date: string) => `${Math.min(100, Math.max(0, (daysBetween(start, date) / length!) * 100))}%`;
  const week = Math.floor(daysBetween(start, now) / 7) + 1;
  const began = start <= now;
  const over = end !== null && end < now;
  const full = { day: "numeric", month: "short", year: "numeric" } as const;
  const goals = length ? plan.goals?.flatMap((g) => g.date ?? (g.day !== undefined ? dateOf(plan, g.day) : [])) ?? [] : [];
  return (
    <div className="grid gap-2">
      <div className="relative mx-1.5 my-1 h-1.5" aria-hidden="true">
        <div className={cx("absolute inset-0 rounded-full", length ? "bg-line" : "bg-linear-to-r from-line from-50% to-transparent")} />
        {began && <div className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: length ? at(now) : "50%" }} />}
        <span className={cx("absolute top-1/2 left-0 size-3.5 -translate-1/2 rounded-full border-2 border-accent", began ? "bg-accent" : "bg-background")} />
        {began && !over && <span className="absolute top-1/2 size-3.5 -translate-1/2 rounded-full border-2 border-accent bg-background" style={{ left: length ? at(now) : "50%" }} />}
        {goals.map((date, i) => <span key={i} className="absolute top-1/2 size-2.5 -translate-1/2 rotate-45 bg-warning" style={{ left: at(date) }} />)}
        {length && <span className={cx("absolute top-1/2 left-full size-3.5 -translate-1/2 rounded-full border-2", over ? "border-accent bg-accent" : "border-muted bg-background")} />}
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-3 text-sm">
        <div><span className="flex items-center gap-1 text-muted"><FlagTriangleRight size={14} aria-hidden="true" />{began ? "Started" : "Starts"}</span><strong className="font-medium">{day(start, full)}</strong></div>
        <span className="text-center text-muted">{over ? "Over" : began && `Week ${week}${length ? ` of ${Math.ceil((length + 1) / 7)}` : ""}`}</span>
        <div className="justify-self-end text-right"><span className="flex items-center justify-end gap-1 text-muted"><Flag size={14} aria-hidden="true" />{over ? "Ended" : "Ends"}</span><strong className="font-medium">{end ? day(end, full) : "When you say so"}</strong>{onEnd}</div>
      </div>
    </div>
  );
}

/** How many exercises and sessions a card shows at first. */
const KEY = 4;
const FIRST = 6;
/** A session at a glance: when it is, and what it is made of. Warm-ups are left out. */
function SessionTile({ plan, session, definitions, dimensions }: { plan: Plan; session: PlanSession; definitions: Definitions; dimensions: Dimensions }) {
  const exercises = flatPlanned(session.entries).map((e) => e.entry).filter((e) => !e.tags?.includes("warmup"));
  const facts = planFacts(session, dimensions);
  return (
    <li className="grid content-start gap-2 rounded-lg bg-panel p-3">
      <div className="flex items-start gap-2.5">
        {session.sport && <span className="grid size-9 shrink-0 place-items-center rounded-full bg-background text-accent"><SportIcon sport={session.sport} /></span>}
        <div className="min-w-0"><h4 className="font-semibold wrap-anywhere">{title(session.id)}</h4><p className={hint}>{whenText(plan, session)}</p></div>
      </div>
      {facts && <p className="text-sm first-letter:uppercase">{facts}</p>}
      {exercises.length > 0 && (
        <ul className="grid gap-1.5 border-t border-line pt-2 text-sm">{exercises.slice(0, KEY).map((e, i) => (
          <li key={i}><span className="block font-medium">{title(e.exercise)}</span><span className="block text-muted">{showSets(e.sets, definitions.exercise(e.exercise), dimensions).filter(Boolean).join(", ")}</span></li>
        ))}{exercises.length > KEY && <li className="text-muted">and {exercises.length - KEY} more</li>}</ul>
      )}
    </li>
  );
}

export function PlanCard({ stored, save, onEdit, onDelete, busy, run, overview, definitionsFor }: {
  stored: StoredPlan; save: Save; onEdit(): void; onDelete(): void; busy: string; run: Run; overview: Overview; definitionsFor(pins: string[]): Definitions;
}) {
  const { plan } = stored;
  const { dimensions } = overview;
  const definitions = definitionsFor(plan.packs);
  const now = today();
  const end = lastDate(plan);
  const name = title(plan.plan);
  const [all, setAll] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [wrong, setWrong] = useState("");
  // What was only for days that are over is in the weeks before, and in the document.
  const over = (s: PlanSession) => s.date !== undefined ? s.date < now : !!plan.start && !repeats(s) && !!s.days?.every((d) => dateOf(plan, d) < now);
  const ahead = sessionsOf(plan).filter((s) => !over(s));
  const sessions = ahead.length && !all ? ahead.slice(0, FIRST) : sessionsOf(plan);
  const hidden = sessionsOf(plan).length - sessions.length;
  const canEnd = plan.start && plan.start <= now && (!end || end > now);
  return (
    <article className="grid grid-cols-1 gap-4 rounded-lg border border-line p-4" aria-label={name}>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0"><h3 className="text-lg wrap-anywhere">{name}</h3>{plan.description && <p className="text-sm">{plan.description}</p>}</div>
        <div className="-mt-1.5 -mr-2 whitespace-nowrap text-muted"><IconButton icon={Pencil} size={18} label={`Edit ${name}`} disabled={!!busy} onClick={onEdit} /><IconButton icon={Trash2} size={18} label={`Delete ${name}`} disabled={!!busy} onClick={onDelete} /></div>
      </header>
      <Course plan={plan} end={end} onEnd={canEnd && <button className={cx(quiet, "-my-1 -mr-2 ml-auto block")} disabled={!!busy} onClick={() => void save(stored, `${name} ends today.`, (p) => endPlan(p, now))}>End it today</button>} />
      {plan.goals && <ul className="grid gap-1.5 text-sm" aria-label="Goals">{plan.goals.map((g) => <li key={g.id} className="flex gap-2"><Trophy size={16} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />{showGoal(g, plan, definitions, dimensions)}</li>)}</ul>}
      {plan.blocks && <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm" aria-label="Blocks">{plan.blocks.map((b, i) => <li key={i} className="flex items-center gap-1.5">{i > 0 && <ChevronRight size={16} className="text-muted" aria-hidden="true" />}<span className="rounded-full bg-panel px-3 py-1">{title(b)}</span></li>)}</ol>}
      {sessions.length > 0 && <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,14rem),1fr))] gap-2.5" aria-label="Sessions">{sessions.map((s) => <SessionTile key={s.id} plan={plan} session={s} definitions={definitions} dimensions={dimensions} />)}</ul>}
      {(hidden > 0 || all) && <button className={cx(quiet, "-my-2 -ml-2 justify-self-start")} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show ${hidden} more${ahead.length <= FIRST ? ", now over" : ""}`}</button>}
      <div className="grid gap-2">
        <details onToggle={(e) => { setText(e.currentTarget.open ? toYaml(plan) : null); setWrong(""); }}>
          <summary>Document</summary>
          {text !== null && (
            <div className="mt-2 grid gap-2">
              <textarea className="font-mono text-sm" rows={16} spellCheck={false} aria-label={`${name} as text`} value={text} onChange={(e) => setText(e.target.value)} />
              {wrong && <p className={error} role="alert">{wrong}</p>}
              <div className="flex gap-2"><button disabled={!!busy || text === toYaml(plan)} onClick={() => void api.readPlan(text).then((next) => save(stored, "The plan is changed.", () => next, summaryOf(plan, next)).then(() => setWrong("")), (e: Error) => setWrong(e.message))}>Save text</button>
                <button onClick={() => void navigator.clipboard?.writeText(text)}>Copy</button></div>
            </div>
          )}
        </details>
        <Versions stored={stored} save={save} busy={busy} run={run} />
      </div>
    </article>
  );
}
