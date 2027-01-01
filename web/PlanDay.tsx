import { useState } from "react";
import { CircleCheck, Pencil, Play, Trash2, CalendarArrowUp, Flag, FlagTriangleRight } from "lucide-react";
import type { Definitions } from "../src/core/definitions.ts";
import { SportIcon } from "./SportIcon.tsx";
import { addSession, asId, changeSession, dayOf, lastDate, moveSession, occurrences, planAgain, repeats, shiftPlan, skipSession, withPins, type Logged } from "../src/core/plans.ts";
import { addDays, mondayOf } from "../src/core/time.ts";
import type { Plan, PlanExerciseEntry, PlanSession, StoredPlan } from "../src/core/types.ts";
import type { Overview } from "./api.ts";
import { CHIP, Labelled } from "./Editor.tsx";
import { IconButton } from "./IconButton.tsx";
import type { Run } from "./Logs.tsx";
import { PlanSessionEditor } from "./PlanEditor.tsx";
import type { Save } from "./PlanCard.tsx";
import { day, exercisesIn, planFacts, today, type Planned } from "./planning.ts";
import { title } from "./show.ts";
import { Entries } from "./Summary.tsx";
import { cx, hint, primary, quiet, tag } from "./ui.ts";

const longWeekday = (date: string) => day(date, { weekday: "long" });

export interface PlanProps {
  overview: Overview;
  logged: Logged[];
  definitionsFor(pins: string[]): Definitions;
  busy: string;
  run: Run;
  /** Saves a plan, new or changed, and shows it. */
  onPlan(plan: Plan, revision?: number, message?: string): Promise<StoredPlan>;
  onStart(item: Planned): void;
  onDone(item: Planned): void;
}

/** Saves changes to plans, with the last one to undo. */
export function useSaver({ overview, busy, run, onPlan }: PlanProps) {
  const [undo, setUndo] = useState<{ before: { plan: Plan; revision: number }[]; what: string } | null>(null);

  /** Every change to a saved plan goes through here, so it can be undone. */
  const saveAll = (changed: [StoredPlan, (plan: Plan) => Plan][], what: string, message = what) => run("Saving", async () => {
    const before: { plan: Plan; revision: number }[] = [];
    for (const [stored, change] of changed) {
      const saved = await onPlan(change(withPins(stored.plan, overview.pins)), stored.revision, message.replace(/\.$/, ""));
      before.push({ plan: stored.plan, revision: saved.revision });
      setUndo({ before: [...before], what });
    }
  });
  const save: Save = (stored, what, change, message) => saveAll([[stored, change]], what, message);
  const undone = undo && (
    <p className="flex items-center justify-between gap-4 bg-panel px-4 py-2" role="status">{undo.what}
      <button className={quiet} disabled={!!busy} onClick={() => void run("Saving", async () => { for (const { plan, revision } of undo.before) await onPlan(plan, revision, `Undo: ${undo.what.replace(/\.$/, "")}`); setUndo(null); })}>Undo</button></p>
  );
  return { save, saveAll, undone, forget: () => setUndo(null) };
}
export type SaveAll = (changed: [StoredPlan, (plan: Plan) => Plan][], what: string, message?: string) => Promise<void>;

/** The first and last day of a plan. */
const MARK = "flex items-center gap-1.5 text-sm font-medium text-accent";
export type DayProps = PlanProps & { date: string; setDate(date: string): void; save: Save };

/** What is planned for a day, across all plans. */
export function DayPlan({ date, setDate, save, items, selected, setSelected, adding, onAdded, ...props }: DayProps & {
  items: Planned[]; selected: string | null; setSelected(key: string | null): void; adding: boolean; onAdded(): void;
}) {
  const { plans } = props.overview;
  const going = plans.filter(({ plan }) => plan.start && !plan.blocks && plan.start <= date && (lastDate(plan) ?? date) >= date);
  return (
    <div className="grid min-w-0 content-center gap-2">
      {plans.flatMap(({ plan }) => [
        plan.start === date && <span key={`${plan.plan} start`} className={MARK}><FlagTriangleRight size={16} aria-hidden="true" />{title(plan.plan)} starts</span>,
        lastDate(plan) === date && <span key={`${plan.plan} end`} className={MARK}><Flag size={16} aria-hidden="true" />{title(plan.plan)} ends</span>,
      ])}
      {!items.length && !adding && !plans.some(({ plan }) => plan.start === date || lastDate(plan) === date) && <span className="text-sm text-muted">–</span>}
      {items.map((item) => {
        const key = `${item.plan.plan}/${item.session.id} ${date}`;
        return <PlannedItem key={key} {...props} item={item} stored={plans.find((p) => p.plan.plan === item.plan.plan)!} save={save} open={selected === key} onOpen={() => setSelected(selected === key ? null : key)} onMoved={(to) => { setSelected(null); if (to) setDate(to); }} />;
      })}
      {adding && (going.length ? <NewSession {...props} dated={going} date={date} onClose={onAdded} save={save} /> : <p className={hint}>No plan goes on that day.</p>)}
    </div>
  );
}

type Scope = "once" | "every" | "rest";
function ScopeChoice({ value, onChange, choices }: { value: Scope; onChange(scope: Scope): void; choices: [Scope, string][] }) {
  if (choices.length < 2) return null;
  return (
    <div role="radiogroup" aria-label="Which ones" className="flex flex-wrap gap-1.5">{choices.map(([scope, label]) => (
      <button key={scope} type="button" role="radio" aria-checked={value === scope} className={cx(CHIP, value === scope ? "border-accent bg-accent text-on-accent" : "border-line bg-transparent text-muted")} onClick={() => onChange(scope)}>{label}</button>
    ))}</div>
  );
}

function PlannedItem({ item, stored, save, open, onOpen, onMoved, overview, definitionsFor, busy, onStart, onDone }: PlanProps & {
  item: Planned; stored: StoredPlan; save: Save; open: boolean; onOpen(): void; onMoved(to?: string): void;
}) {
  const { plan, session, done } = item;
  const date = item.date!;
  const now = today();
  const { dimensions } = overview;
  const definitions = definitionsFor(plan.packs);
  const [doing, setDoing] = useState<"move" | "skip" | "edit" | null>(null);
  const [scope, setScope] = useState<Scope>("once");
  const [edited, setEdited] = useState(session);
  const name = title(session.id);
  const begin = (what: typeof doing) => { setDoing(doing === what ? null : what); setScope("once"); setEdited(session); };
  const every = scope === "every";
  // There is a next time if the plan repeats, or has it on this weekday later on.
  const recurs = repeats(session) || !!session.days?.some((d) => d > dayOf(plan, date) && (d - dayOf(plan, date)) % 7 === 0);
  const each = session.weekdays || session.every === 7 ? `Every ${longWeekday(date)}` : session.every ? "Every time" : `Every ${longWeekday(date)} from here`;
  // A day that is over may be from an earlier version, which the plan no longer follows.
  const still = date >= now || occurrences(stored.plan, date, date).some((o) => o.session.id === session.id);
  const choices: [Scope, string][] = [["once", "Only this one"], ...(recurs && still ? [["every", each] as [Scope, string]] : [])];
  const act = (what: string, change: (plan: Plan) => Plan, to?: string) => void save(stored, what, change).then(() => onMoved(to));
  const move = (to: string) => {
    if (!to || to === date) return;
    if (scope === "rest") act(`Everything from ${day(date)} is moved to ${day(to)}.`, (p) => shiftPlan(p, date, to, now), to);
    else act(date < now && !every ? `${name} is planned again on ${day(to)}.` : `${name} is moved to ${every ? longWeekday(to) : day(to)}.`, (p) => (date < now && !every ? planAgain(p, session, to, now) : moveSession(p, session.id, date, to, every, now)), to);
  };
  const near = Array.from({ length: 7 }, (_, i) => addDays(mondayOf(date) < now ? now : mondayOf(date), i)).filter((d) => d !== date);
  const missed = date < now && scope === "once" && <p className={hint}>You missed this one. It stays in the plan as not done, and is planned again on the new day.</p>;
  const stays = scope === "rest" && <p className={hint}>Sessions on fixed weekdays and dates stay on them. Weekday sessions before the new date are left out.</p>;
  return (
    <article className="min-w-0">
      <button className="flex w-full items-center justify-between gap-3 border-transparent bg-transparent p-0 text-left" aria-expanded={open} onClick={onOpen}>
        <span className="min-w-0"><span className="flex items-center gap-2"><SportIcon sport={session.sport} size={18} /><strong className="font-medium">{name}</strong></span>
          <span className={cx(hint, "block")}>{[planFacts(session, dimensions), exercisesIn(session)].filter(Boolean).join(" · ")}</span></span>
        {done ? <span className="flex shrink-0 items-center gap-1 text-sm text-accent"><CircleCheck size={18} aria-hidden="true" />Done</span> : date < now && <span className={cx(tag, "shrink-0")}>Not done</span>}
      </button>
      {open && (
        <div className="mt-2 grid grid-cols-1 gap-3 pb-2 text-ink">
          {session.notes && <em className="text-sm">{session.notes}</em>}
          {session.entries && doing !== "edit" && <Entries<PlanExerciseEntry> entries={session.entries} definitions={definitions} dimensions={dimensions} />}
          {done ? <a className="text-sm" href={`#session/${done.id}`}>See what you did{done.date !== date && `, on ${day(done.date)}`}</a> : (
            <div className="flex flex-wrap gap-2">
              <button className={cx(date <= now && primary, "flex items-center gap-1.5")} disabled={!!busy} onClick={() => onStart(item)}><Play size={16} aria-hidden="true" />Start</button>
              {date <= now && <button disabled={!!busy} onClick={() => onDone(item)}>Already done</button>}
              <div className="flex gap-2">
                <IconButton icon={CalendarArrowUp} size={20} look="outlined" className="aria-expanded:border-accent aria-expanded:text-accent" label={`Move ${name}`} aria-expanded={doing === "move"} disabled={!!busy} onClick={() => begin("move")} />
                {date >= now && <IconButton icon={Trash2} size={20} look="outlined" className="aria-expanded:border-accent aria-expanded:text-accent" label={`Remove ${name}`} aria-expanded={doing === "skip"} disabled={!!busy} onClick={() => begin("skip")} />}
                {date >= now && <IconButton icon={Pencil} size={20} look="outlined" className="aria-expanded:border-accent aria-expanded:text-accent" label={`Change ${name}`} aria-expanded={doing === "edit"} disabled={!!busy} onClick={() => begin("edit")} />}
              </div>
            </div>
          )}
          {doing === "move" && !done && (
            <div className="grid gap-3 border-l-2 border-accent pl-3" role="group" aria-label={`Move ${name}`}>
              <ScopeChoice value={scope} onChange={setScope} choices={[...choices, ["rest", "This and everything after"]]} />
              <div className="flex flex-wrap items-center gap-1.5">
                {near.map((d) => <button key={d} className={cx(CHIP, "border-muted")} disabled={!!busy} onClick={() => move(d)}>{d === now ? "Today" : every ? longWeekday(d) : day(d, { weekday: "short", day: "numeric" })}</button>)}
                <label className="flex items-center gap-2 text-sm text-muted">or <input type="date" className="w-auto!" min={now} aria-label="Another date" onChange={(e) => e.target.value.length === 10 && Number(e.target.value.slice(0, 4)) > 2000 && move(e.target.value)} /></label>
              </div>
              {stays}{missed}
            </div>
          )}
          {doing === "skip" && !done && (
            <div className="grid gap-3 border-l-2 border-accent pl-3" role="group" aria-label={`Remove ${name}`}>
              <ScopeChoice value={scope} onChange={setScope} choices={choices} />
              <button className={cx(primary, "justify-self-start")} disabled={!!busy} onClick={() => act(every ? session.weekdays || !session.every ? `${name} is removed from ${longWeekday(date)}s.` : `${name} is removed.` : `${name} on ${day(date)} is removed.`, (p) => skipSession(p, session.id, date, every, now))}>Remove it</button>
            </div>
          )}
          {doing === "edit" && !done && (
            <div className="grid gap-3 border-l-2 border-accent pl-3" role="group" aria-label={`Change ${name}`}>
              <PlanSessionEditor session={edited} onChange={setEdited} definitions={definitionsFor(withPins(plan, overview.pins).packs)} dimensions={dimensions} />
              <ScopeChoice value={scope} onChange={setScope} choices={repeats(session) || (session.days?.length ?? 1) > 1 ? [["once", "Only this one"], ["every", "Every time"]] : []} />
              <button className={cx(primary, "justify-self-start")} disabled={!!busy} onClick={() => act(`${name} is changed.`, (p) => changeSession(p, edited, every ? null : date, now))}>Save change</button>
            </div>
          )}
        </div>
      )}
    </article>
  );
}

function NewSession({ dated, date, onClose, save, overview, definitionsFor, busy }: PlanProps & { dated: StoredPlan[]; date: string; onClose(): void; save: Save }) {
  const [into, setInto] = useState(dated[0]!.plan.plan);
  const [session, setSession] = useState<PlanSession>({ id: "session" });
  const [scope, setScope] = useState<Scope>("once");
  const stored = dated.find((p) => p.plan.plan === into)!;
  const { plan } = stored;
  return (
    <div className="grid grid-cols-1 gap-3 border-l-2 border-accent pl-3" role="group" aria-label={`New session on ${day(date)}`}>
      {dated.length > 1 && <Labelled label="Plan"><select value={into} onChange={(e) => setInto(e.target.value)}>{dated.map((p) => <option key={p.plan.plan} value={p.plan.plan}>{title(p.plan.plan)}</option>)}</select></Labelled>}
      <PlanSessionEditor session={session} onChange={setSession} rename={(n) => asId(n) || "session"} definitions={definitionsFor(withPins(plan, overview.pins).packs)} dimensions={overview.dimensions} />
      <ScopeChoice value={scope} onChange={setScope} choices={[["once", "Only this day"], ["every", `Every ${longWeekday(date)}`]]} />
      <div className="flex gap-2">
        <button className={primary} disabled={!!busy} onClick={() => void save(stored, "The session is added.", (p) => addSession(p, session.id === "session" && session.sport ? { ...session, id: asId(session.sport) || "session" } : session, date, scope === "every")).then(onClose)}>Add to plan</button>
        <button onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}
