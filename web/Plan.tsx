import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, CircleCheck, FileText, MessageSquareText, Pencil, Play } from "lucide-react";
import type { Definitions } from "../src/core/definitions.ts";
import type { PlanDraft } from "../src/core/draft-plan.ts";
import type { Line } from "../src/core/interpret.ts";
import { SportIcon } from "./SportIcon.tsx";
import { activeIn, addSession, agenda, asId, changesBetween, changeSession, dateOf, dayOf, editions, endPlan, isInTurn, lastDate, moveSession, nextInTurn, occurrences, planAgain, repeats, sessionsOf, shiftPlan, skipDates, skipSession, summaryOf, waiting, withPins, type Change, type Logged } from "../src/core/plans.ts";
import { addDays, mondayOf } from "../src/core/time.ts";
import type { Dimensions, Goal, Plan, PlanExerciseEntry, PlanSession, PlanVersion, StoredPlan } from "../src/core/types.ts";
import { diffLines } from "../src/core/diff.ts";
import { formatTarget } from "../src/core/targets.ts";
import { toYaml } from "../src/core/yaml.ts";
import { api, timeZone, type Overview } from "./api.ts";
import { CHIP, Labelled } from "./Editor.tsx";
import { useKept } from "./kept.ts";
import type { Run } from "./Logs.tsx";
import { MessageBox } from "./MessageBox.tsx";
import { blankPlan, Clashes, PlanReview, PlanSessionEditor, whenText, type OpenPlan } from "./PlanEditor.tsx";
import { exercisesIn, planFacts, today, type Planned } from "./planning.ts";
import { dimensionName, showSets, title, words } from "./show.ts";
import { Entries } from "./Summary.tsx";
import { canListen } from "./voice.ts";
import { cx, error, fields as fieldGrid, heading, hint, notice, page, primary, question, quiet, section, tag } from "./ui.ts";

const day = (date: string, options: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { ...options, timeZone: "UTC" });
const longWeekday = (date: string) => day(date, { weekday: "long" });

interface Props {
  overview: Overview;
  logged: Logged[];
  definitionsFor(pins: string[]): Definitions;
  busy: string;
  run: Run;
  /** Saves a plan, new or changed, and shows it. */
  onPlan(plan: Plan, revision?: number, message?: string): Promise<StoredPlan>;
  onDelete(stored: StoredPlan): Promise<void>;
  onStart(item: Planned): void;
  onDone(item: Planned): void;
}

export function PlanPage(props: Props) {
  const { overview, logged, definitionsFor, busy, run, onPlan, onDelete } = props;
  const { plans } = overview;
  const [open, setOpen] = useKept<OpenPlan | null>("plan-draft", null);
  const [week, setWeek] = useState(() => mondayOf(today()));
  const [undo, setUndo] = useState<{ before: { plan: Plan; revision: number }[]; what: string } | null>(null);
  const [adding, setAdding] = useState(false);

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

  if (open) {
    return <PlanReview open={open} setOpen={setOpen} overview={overview} definitions={definitionsFor(open.plan.packs)} busy={busy} run={run}
      onSave={async (plan, revision) => { await onPlan(plan, revision); setUndo(null); setAdding(false); }} />;
  }
  const editPlan = ({ plan, revision }: StoredPlan) => setOpen({ plan: withPins(plan, overview.pins), revision, questions: [], problems: [], unsaid: [], said: [] });
  return (
    <main className={cx(page, "grid max-w-184 grid-cols-1 gap-6")}>
      <div className={heading}><h1>Plan</h1>{plans.length > 0 && <button className={quiet} aria-expanded={adding} onClick={() => setAdding(!adding)}>{adding ? "Close" : "New plan"}</button>}</div>
      {(adding || !plans.length) && <AddPlan {...props} setOpen={setOpen} />}
      {plans.length > 0 && (
        <>
          {undo && (
            <p className="flex items-center justify-between gap-4 bg-panel px-4 py-2" role="status">{undo.what}
              <button className={quiet} disabled={!!busy} onClick={() => void run("Saving", async () => { for (const { plan, revision } of undo.before) await onPlan(plan, revision, `Undo: ${undo.what.replace(/\.$/, "")}`); setUndo(null); })}>Undo</button></p>
          )}
          <Week {...props} week={week} setWeek={setWeek} save={save} />
          <InTurn {...props} save={save} />
          {overview.model && plans.some(({ plan }) => !plan.blocks) && <AskForChange {...props} saveAll={saveAll} />}
          <Away {...props} saveAll={saveAll} />
          <section className={section} aria-label="Plans">
            <h2>{plans.length === 1 ? "The plan" : "Plans"}</h2>
            {plans.map((stored) => <PlanCard key={stored.plan.plan} {...props} stored={stored} save={save} onEdit={() => editPlan(stored)}
              onDelete={() => { if (confirm(`Delete ${words(stored.plan.plan)}? Its earlier versions go too. What you have logged stays.`)) void run("Deleting", async () => { await onDelete(stored); setUndo(null); }); }} />)}
          </section>
        </>
      )}
      {!plans.length && !logged.length && <p className={hint}>A plan is kept as a document in the Open Exercise Specification, so you can take it with you.</p>}
    </main>
  );
}

const WAY = "flex items-center gap-2 aria-expanded:border-accent aria-expanded:text-accent";
/** Said, pasted, from a file or by hand. All of them end in the same form. */
function AddPlan({ overview, busy, run, setOpen }: Props & { setOpen(open: OpenPlan): void }) {
  const [way, setWay] = useState<"say" | "text" | null>(overview.model ? "say" : null);
  const [text, setText] = useKept("plan-text", "");
  const [yaml, setYaml] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const read = (what: string) => run("Reading", async () => setOpen({ plan: await api.readPlan(what), questions: [], problems: [], unsaid: [], said: [] }));
  return (
    <section className="grid grid-cols-1 gap-4" aria-label="New plan">
      <div className="flex flex-wrap gap-2">
        {overview.model && <button className={WAY} aria-expanded={way === "say"} onClick={() => setWay("say")}><MessageSquareText size={18} aria-hidden="true" />Describe or paste</button>}
        <button className={WAY} onClick={() => setOpen(blankPlan(overview.pins))}><Pencil size={18} aria-hidden="true" />By hand</button>
        <button className={WAY} aria-expanded={way === "text"} onClick={() => setWay("text")}><FileText size={18} aria-hidden="true" />OES file</button>
      </div>
      {way === "say" && (
        <div className="grid gap-2">
          <p className={hint}>Paste a plan from anywhere, say what you do each week, or ask for one: “Three days of strength a week for ten weeks, squats and pull-ups.”</p>
          <MessageBox text={text} setText={setText} busy={busy} run={run} canRecord={overview.transcriber !== null && canListen()} placeholder="Squats 4 × 6–8 on Mondays and Thursdays, a long run on Sundays"
            onText={(what) => void run("Reading", async () => {
              const said: Line[] = [{ from: "user", text: what }];
              setOpen({ ...await api.interpretPlan(said), said });
              setText("");
            })} />
        </div>
      )}
      {way === "text" && (
        <div className="grid gap-2">
          <Labelled label="A plan in the Open Exercise Specification"><textarea className="font-mono text-sm" rows={8} spellCheck={false} value={yaml} onChange={(e) => setYaml(e.target.value)} placeholder={'plan: "winter_base"\nversion: "0.1"'} /></Labelled>
          <div className="flex gap-2"><button className={primary} disabled={!!busy || !yaml.trim()} onClick={() => void read(yaml)}>Read it</button><button disabled={!!busy} onClick={() => input.current!.click()}>Choose a file</button></div>
          <input ref={input} type="file" hidden aria-label="Plan file" accept=".yaml,.yml,.json,text/*" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void file.text().then(read); }} />
        </div>
      )}
    </section>
  );
}

type Save = (stored: StoredPlan, what: string, change: (plan: Plan) => Plan, message?: string) => Promise<void>;
type SaveAll = (changed: [StoredPlan, (plan: Plan) => Plan][], what: string, message?: string) => Promise<void>;

function Week({ week, setWeek, save, ...props }: Props & { week: string; setWeek(week: string): void; save: Save }) {
  const { overview, logged } = props;
  const now = today();
  const thisWeek = mondayOf(now);
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const items = agenda(overview.plans.map((p) => editions(p, timeZone)), logged, week, addDays(week, 6));
  const dated = overview.plans.filter(({ plan }) => plan.start && !plan.blocks && (lastDate(plan) ?? week) >= week);
  const go = (to: string) => { setWeek(to); setSelected(null); setAdding(null); };
  if (!overview.plans.some(({ plan }) => plan.start && !plan.blocks)) return null;
  return (
    <section aria-label="Week">
      <div className="flex items-center justify-between">
        <button className="border-transparent bg-transparent px-2" aria-label="Week before" onClick={() => go(addDays(week, -7))}><ChevronLeft size={20} aria-hidden="true" /></button>
        <h2>{week === thisWeek ? "This week" : week === addDays(thisWeek, 7) ? "Next week" : `${day(week, { day: "numeric", month: "short" })} – ${day(addDays(week, 6), { day: "numeric", month: "short", year: "numeric" })}`}</h2>
        <button className="border-transparent bg-transparent px-2" aria-label="Week after" onClick={() => go(addDays(week, 7))}><ChevronRight size={20} aria-hidden="true" /></button>
      </div>
      {week !== thisWeek && <button className={cx(quiet, "mx-auto block")} onClick={() => go(thisWeek)}>Back to this week</button>}
      <Clashes plans={overview.plans.map((p) => p.plan)} from={week > now ? week : now} to={addDays(week, 6)} />
      <ol className="mt-2">{Array.from({ length: 7 }, (_, i) => addDays(week, i)).map((date) => {
        const own = items.filter((i) => i.date === date);
        return (
          <li key={date} className={cx("grid grid-cols-[4rem_1fr] gap-x-3 border-t border-line py-2", date < now && "text-muted")} aria-current={date === now ? "date" : undefined}>
            <button className={cx("flex flex-col items-start border-transparent bg-transparent p-0 text-left text-sm", date === now && "font-semibold text-accent")} aria-expanded={adding === date} aria-label={`${day(date, { weekday: "long", day: "numeric", month: "long" })}, add a session`} title="Add a session" onClick={() => setAdding(adding === date ? null : date)}>
              <span>{day(date, { weekday: "short" })}</span><span>{day(date, { day: "numeric", month: "short" })}</span></button>
            <div className="grid min-w-0 content-center gap-2">
              {!own.length && adding !== date && <span className="text-sm text-muted">–</span>}
              {own.map((item) => {
                const key = `${item.plan.plan}/${item.session.id} ${date}`;
                const stored = overview.plans.find((p) => p.plan.plan === item.plan.plan)!;
                return <PlannedItem key={key} {...props} item={item} stored={stored} save={save} open={selected === key} onOpen={() => setSelected(selected === key ? null : key)} onMoved={(to) => { setSelected(null); if (to) setWeek(mondayOf(to)); }} />;
              })}
              {adding === date && !dated.some(({ plan }) => plan.start! <= date && (lastDate(plan) ?? date) >= date) && <p className={hint}>No plan goes on that day.</p>}
              {adding === date && dated.some(({ plan }) => plan.start! <= date && (lastDate(plan) ?? date) >= date) && <NewSession {...props} dated={dated.filter(({ plan }) => plan.start! <= date && (lastDate(plan) ?? date) >= date)} date={date} onClose={() => setAdding(null)} save={save} />}
            </div>
          </li>
        );
      })}</ol>
    </section>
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

function PlannedItem({ item, stored, save, open, onOpen, onMoved, overview, definitionsFor, busy, onStart, onDone }: Props & {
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
              <button aria-expanded={doing === "move"} disabled={!!busy} onClick={() => begin("move")}>Move</button>
              {date >= now && <button aria-expanded={doing === "skip"} disabled={!!busy} onClick={() => begin("skip")}>Remove</button>}
              {date >= now && <button aria-expanded={doing === "edit"} disabled={!!busy} onClick={() => begin("edit")}>Change</button>}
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

function NewSession({ dated, date, onClose, save, overview, definitionsFor, busy }: Props & { dated: StoredPlan[]; date: string; onClose(): void; save: Save }) {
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

/** Sessions without days, and plans that have not been given a start. */
function InTurn({ overview, logged, busy, onStart, onDone, save }: Props & { save: Save }) {
  const monday = mondayOf(today());
  const unstarted = waiting(overview.plans.map((p) => p.plan), today());
  return overview.plans.map((stored) => {
    const { plan } = stored;
    const next = nextInTurn(plan, logged, today());
    const waits = unstarted.includes(plan);
    if (!next && !waits) return null;
    return (
      <section key={plan.plan} className={section} aria-label={title(plan.plan)}>
        {waits && (
          <div className="flex flex-wrap items-center gap-2"><p className="basis-full">When does {words(plan.plan)} start?</p>
            {([["This week", monday], ["Next week", addDays(monday, 7)]] as const).map(([label, start]) => <button key={label} disabled={!!busy} onClick={() => void save(stored, `${title(plan.plan)} starts on ${day(start)}.`, (p) => ({ ...p, start }))}>{label}</button>)}
          </div>
        )}
        {next && (
          <>
            <h2>{title(plan.plan)}, in turn</h2>
            <ul className="grid gap-2">{sessionsOf(plan).filter(isInTurn).map((session) => (
              <li key={session.id} className="flex items-center justify-between gap-3">
                <div className="min-w-0"><span className="flex items-center gap-2"><SportIcon sport={session.sport} size={18} /><span className="font-medium">{title(session.id)}</span>{session === next && <span className={tag}>next</span>}</span>
                  <span className={cx(hint, "block")}>{[planFacts(session, overview.dimensions), exercisesIn(session)].filter(Boolean).join(" · ")}</span></div>
                <div className="flex shrink-0 gap-2"><button className={quiet} disabled={!!busy} onClick={() => onDone({ plan, session })}>Already done</button>
                  <button className={session === next ? primary : undefined} disabled={!!busy} aria-label={`Start ${title(session.id)}`} onClick={() => onStart({ plan, session })}>Start</button></div>
              </li>
            ))}</ul>
          </>
        )}
      </section>
    );
  });
}

function showChange({ kind, session, date, to }: Change): ReactNode {
  const name = <strong className="font-medium">{title(session.id)}</strong>;
  if (kind === "moved") return <>{name} moves from {day(date!)} to {day(to!)}</>;
  if (kind === "removed") return <>{name} on {day(date!)} is removed</>;
  if (kind === "added") return <>{name} is added on {day(date!)}</>;
  return <>{name} has new contents</>;
}

/** Life comes up. Say so, look at what it does to the plan, and accept it. */
function AskForChange({ overview, busy, run, saveAll }: Props & { saveAll: SaveAll }) {
  const plans = overview.plans.filter(({ plan }) => !plan.blocks);
  const [about, setAbout] = useState(plans[0]!.plan.plan);
  const stored = plans.find((p) => p.plan.plan === about) ?? plans[0]!;
  const [text, setText] = useState("");
  const [asked, setAsked] = useState<{ draft: PlanDraft; said: Line[]; revision: number } | null>(null);
  // Something else changed the plan, so the suggestion is out of date.
  const current = asked && asked.revision === stored.revision && asked.draft.plan.plan === stored.plan.plan ? asked : null;
  const changes = current ? changesBetween(stored.plan, current.draft.plan, today()) : [];
  const say = (what: string) => run("Reading", async () => {
    const said: Line[] = [...(current?.said ?? []), ...(current?.draft.questions ?? []).map((q) => ({ from: "app" as const, text: q })), { from: "user", text: what }];
    setAsked({ draft: await api.interpretPlan(said, stored.plan, true), said, revision: stored.revision });
    setText("");
  });
  const { questions = [], problems = [], unsaid = [] } = current?.draft ?? {};
  const same = current && (["sessions", "start", "end", "goals"] as const).every((k) => JSON.stringify(current.draft.plan[k]) === JSON.stringify(stored.plan[k]));
  const away = current?.draft.away ?? [];
  const others = overview.plans.filter((p) => p !== stored && away.some(({ from, to }) => activeIn(p.plan, from, to)));
  const leave = (plan: Plan) => away.filter(({ from, to }) => activeIn(plan, from, to)).reduce((p, { from, to }) => skipDates(p, from, to, today()), plan);
  const ends = current && current.draft.plan.end !== stored.plan.end ? lastDate(current.draft.plan) : null;
  return (
    <section className={section} aria-label="Change of plans">
      <h2>Something came up?</h2>
      {plans.length > 1 && <Labelled label="Plan"><select value={stored.plan.plan} onChange={(e) => { setAbout(e.target.value); setAsked(null); }}>{plans.map(({ plan }) => <option key={plan.plan} value={plan.plan}>{title(plan.plan)}</option>)}</select></Labelled>}
      {questions.map((q) => <p className={question} key={q}>{q}</p>)}
      {problems.length > 0 && <ul className={cx(error, "list-disc pl-5")}>{problems.map((p, i) => <li key={i}>{p.message}</li>)}</ul>}
      {current && !problems.length && !same && (
        <div className="grid gap-3 bg-panel p-4" role="status">
          <ul className="grid gap-1">{changes.slice(0, 12).map((c, i) => <li key={i}>{showChange(c)}</li>)}</ul>
          {changes.length > 12 && <p className={hint}>And {changes.length - 12} more in the next eight weeks.</p>}
          {ends && <p>The plan ends on {day(ends)}.</p>}
          {others.length > 0 && <p>{others.map((p) => title(p.plan.plan)).join(" and ")} {others.length === 1 ? "has" : "have"} the same days off.</p>}
          {!changes.length && !ends && <p>This changes the plan more than eight weeks ahead.</p>}
          <Clashes plans={[current.draft.plan, ...plans.filter((p) => p !== stored).map((p) => leave(p.plan))]} from={today()} to={addDays(today(), 20)} />
          {unsaid.length > 0 && <p className={notice}>Not in your words, so check: {unsaid.join(", ")}</p>}
          <div className="flex gap-2"><button className={primary} disabled={!!busy} onClick={() => void saveAll([[stored, () => current.draft.plan], ...others.map((p): [StoredPlan, (plan: Plan) => Plan] => [p, leave])], others.length ? "The plans are changed." : "The plan is changed.", current.said.filter((l) => l.from === "user").map((l) => l.text).join(" / ")).then(() => setAsked(null))}>Change the plan</button><button onClick={() => setAsked(null)}>Drop it</button></div>
        </div>
      )}
      {current && same && !questions.length && !problems.length && <p className={hint}>Nothing in the plan would change.</p>}
      <MessageBox text={text} setText={setText} onText={(what) => void say(what)} busy={busy} run={run} canRecord={overview.transcriber !== null && canListen()}
        placeholder={questions.length ? "Answer here" : "I can't train on Thursday, move it to Friday"} />
    </section>
  );
}

/** A holiday goes for everything that repeats, in all plans. */
function Away({ overview, busy, saveAll }: Props & { saveAll: SaveAll }) {
  const [{ from, to }, set] = useState({ from: "", to: "" });
  const [open, setOpen] = useState(false);
  const ready = from >= today() && to >= from;
  const active = ready ? overview.plans.filter(({ plan }) => activeIn(plan, from, to)) : [];
  const stay = ready ? agenda(overview.plans.map((p) => p.plan), [], from, to).filter((i) => !repeats(i.session)) : [];
  if (!overview.plans.some(({ plan }) => plan.start && sessionsOf(plan).some(repeats))) return null;
  return (
    <details className="border-t border-line pt-4" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Going away?</summary>
      <div className="mt-3 grid gap-3">
        <p className={hint}>Skips these days in all your plans. You do not need this for a session you missed.</p>
        <div className={fieldGrid}>
          <Labelled label="First day away"><input type="date" min={today()} value={from} onChange={(e) => set({ from: e.target.value, to })} /></Labelled>
          <Labelled label="Last day away"><input type="date" min={from} value={to} onChange={(e) => set({ from, to: e.target.value })} /></Labelled>
        </div>
        {stay.length > 0 && <p className={notice}>Planned for a single date, so move or remove yourself: {stay.map((i) => `${title(i.session.id)} on ${day(i.date)}`).join(", ")}.</p>}
        {ready && !active.length && <p className={hint}>Nothing repeats in those days.</p>}
        <button className={cx(primary, "justify-self-start")} disabled={!!busy || !active.length} onClick={() => void saveAll(active.map((p) => [p, (plan) => skipDates(plan, from, to, today())]), `Nothing repeats from ${day(from)} to ${day(to)}.`).then(() => { set({ from: "", to: "" }); setOpen(false); })}>Skip these days</button>
      </div>
    </details>
  );
}

function showGoal(goal: Goal, plan: Plan, definitions: Definitions, dimensions: Dimensions): string {
  const what = goal.exercise !== undefined ? `${title(goal.exercise)}, ${showSets([goal.target], definitions.exercise(goal.exercise), dimensions).join("")}`
    : (({ text, unit }) => `${dimensionName(goal.dimension)} ${text} ${unit}`.trim())(formatTarget(goal.target, goal.dimension, undefined, dimensions));
  const by = goal.date ?? (goal.day !== undefined && plan.start ? dateOf(plan, goal.day) : undefined);
  return [goal.description, what, by ? `by ${day(by)}` : goal.day !== undefined && `by day ${goal.day}`].filter(Boolean).join(" · ");
}

const DIFF = { "+": "text-accent", "-": "text-error", " ": "text-muted" };
/** Every version that was saved, newest first, with what each one changed. Going back to one saves it as the newest. */
function Versions({ stored, save, busy, run }: Pick<Props, "busy" | "run"> & { stored: StoredPlan; save: Save }) {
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

function PlanCard({ stored, save, onEdit, onDelete, busy, run, overview, definitionsFor }: Omit<Props, "onDelete"> & { stored: StoredPlan; save: Save; onEdit(): void; onDelete(): void }) {
  const { plan } = stored;
  const end = lastDate(plan);
  const [text, setText] = useState<string | null>(null);
  const [wrong, setWrong] = useState("");
  const facts = [
    plan.start && `${plan.start > today() ? "starts" : "started"} ${day(plan.start, { day: "numeric", month: "short", year: "numeric" })}`,
    plan.start && !end && "goes on until you end it",
    end && `${end < today() ? "ended" : "ends"} ${day(end, { day: "numeric", month: "short", year: "numeric" })}`,
  ].filter(Boolean).join(", ");
  return (
    <article className="grid gap-2 border-b border-line pb-4">
      <h3>{title(plan.plan)}</h3>
      {facts && <p className={hint}>{facts.replace(/^./, (c) => c.toUpperCase())}</p>}
      {plan.description && <p className="text-sm">{plan.description}</p>}
      {plan.blocks && <p className="text-sm">Made of {plan.blocks.map((b) => title(b)).join(", ")}, in that order.</p>}
      {plan.sessions && <ul className="text-sm">{plan.sessions.map((s) => <li key={s.id} className="flex gap-2"><span className="grid h-5 w-4 shrink-0 place-items-center text-muted"><SportIcon sport={s.sport} size={16} /></span><span>{title(s.id)}: {whenText(plan, s)}</span></li>)}</ul>}
      {plan.goals && <ul className="text-sm" aria-label="Goals">{plan.goals.map((g) => <li key={g.id}>Goal: {showGoal(g, plan, definitionsFor(plan.packs), overview.dimensions)}</li>)}</ul>}
      <div className="flex flex-wrap gap-2"><button disabled={!!busy} onClick={onEdit}>Edit plan</button>
        {plan.start && plan.start <= today() && (!end || end > today()) && <button disabled={!!busy} onClick={() => void save(stored, `${title(plan.plan)} ends today.`, (p) => endPlan(p, today()))}>End it today</button>}<button disabled={!!busy} onClick={onDelete}>Delete</button></div>
      <details onToggle={(e) => { setText(e.currentTarget.open ? toYaml(plan) : null); setWrong(""); }}>
        <summary>The document</summary>
        {text !== null && (
          <div className="mt-2 grid gap-2">
            <textarea className="font-mono text-sm" rows={16} spellCheck={false} aria-label={`${title(plan.plan)} as text`} value={text} onChange={(e) => setText(e.target.value)} />
            {wrong && <p className={error} role="alert">{wrong}</p>}
            <div className="flex gap-2"><button disabled={!!busy || text === toYaml(plan)} onClick={() => void api.readPlan(text).then((next) => save(stored, "The plan is changed.", () => next, summaryOf(plan, next)).then(() => setWrong("")), (e: Error) => setWrong(e.message))}>Save text</button>
              <button onClick={() => void navigator.clipboard?.writeText(text)}>Copy</button></div>
          </div>
        )}
      </details>
      <Versions stored={stored} save={save} busy={busy} run={run} />
    </article>
  );
}
