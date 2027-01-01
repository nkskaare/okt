import { Check, ChevronLeft, ChevronRight, TriangleAlert, Trophy } from "lucide-react";
import { calendar, clashes, dateOf, editions, lastDate, type Brief, type Item } from "../src/core/plans.ts";
import { addDays, mondayOf } from "../src/core/time.ts";
import type { StoredPlan } from "../src/core/types.ts";
import { timeZone } from "./api.ts";
import { briefName, day, today } from "./planning.ts";
import { title } from "./show.ts";
import { SportIcon } from "./SportIcon.tsx";
import { cx, quiet } from "./ui.ts";

const firstOf = (date: string) => `${date.slice(0, 7)}-01`;
const before = (date: string) => firstOf(addDays(firstOf(date), -1));
const after = (date: string) => firstOf(addDays(firstOf(date), 31));

/** How many sessions a day has room for. */
const ROOM = 4;
const LOOK = { also: "bg-panel text-accent", done: "bg-accent text-on-accent", missed: "border border-dashed border-muted text-muted", planned: "border border-muted bg-background text-ink" };
type State = keyof typeof LOOK;
const SAYS: Record<State, string> = { also: "Also done", done: "Done", missed: "Not done", planned: "Planned" };
const CHIP = "flex h-6 min-w-6 items-center justify-center gap-1 rounded px-0.5 text-xs sm:justify-start sm:px-1.5";

/** A month of everything: a bar for as long as each plan goes on, and the sessions of each day, planned or not. */
export function Month({ plans, briefs, date, setDate }: { plans: StoredPlan[]; briefs: Brief[]; date: string; setDate(date: string): void }) {
  const now = today();
  const month = firstOf(date);
  const from = mondayOf(month);
  const last = addDays(after(date), -1);
  const weeks: string[] = [];
  for (let monday = from; monday <= last; monday = addDays(monday, 7)) weeks.push(monday);
  const to = addDays(weeks.at(-1)!, 6);
  const { items, others } = calendar(plans.map((p) => editions(p, timeZone)), briefs, from, to);
  const hard = new Set(to < now ? [] : clashes(plans.map((p) => p.plan), from > now ? from : now, to).map((c) => c.second.date));
  const goals = new Set(plans.flatMap(({ plan }) => plan.goals?.flatMap((g) => g.date ?? (g.day !== undefined && plan.start ? dateOf(plan, g.day) : [])) ?? []));
  const spans = plans.flatMap(({ plan }) => (plan.start ? [{ id: plan.plan, start: plan.start, end: lastDate(plan) }] : [])).sort((a, b) => (a.start < b.start ? -1 : 1));
  const stateOf = (i: Item): State => (i.done ? "done" : i.date < now ? "missed" : "planned");
  const sessions = [...items.map((i) => ({ date: i.date, name: title(i.session.id), sport: i.session.sport, state: stateOf(i) })),
    ...others.map((b) => ({ date: b.date, name: briefName(b), sport: b.sport, state: "also" as const }))];
  const on = (d: string) => sessions.filter((s) => s.date === d);
  const go = (first: string) => setDate(first === firstOf(now) ? now : first);
  return (
    <section aria-label="Month">
      <div className="flex items-center justify-between">
        <button className="border-transparent bg-transparent px-2" aria-label="Month before" onClick={() => go(before(date))}><ChevronLeft size={20} aria-hidden="true" /></button>
        <h2>{day(month, { month: "long", year: "numeric" }).replace(/^./, (c) => c.toUpperCase())}</h2>
        <button className="border-transparent bg-transparent px-2" aria-label="Month after" onClick={() => go(after(date))}><ChevronRight size={20} aria-hidden="true" /></button>
      </div>
      {month !== firstOf(now) && <button className={cx(quiet, "mx-auto block")} onClick={() => setDate(now)}>Back to today</button>}
      <div className="mt-2 grid grid-cols-7 pb-1 text-center text-xs text-muted" aria-hidden="true">{Array.from({ length: 7 }, (_, i) => <span key={i}>{day(addDays(from, i), { weekday: "short" })}</span>)}</div>
      {weeks.map((monday) => {
        const sunday = addDays(monday, 6);
        const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
        const lanes = spans.filter((s) => s.start <= sunday && (s.end ?? monday) >= monday);
        return (
          <div key={monday} className="grid grid-cols-7 border-t border-line" style={{ gridTemplateRows: `auto repeat(${lanes.length}, auto) minmax(2.25rem, auto)` }}>
            {days.map((d, i) => {
              const own = on(d);
              const label = [day(d, { weekday: "long", day: "numeric", month: "long" }), ...own.map((item) => `${item.name}, ${SAYS[item.state].toLowerCase()}`),
                ...spans.flatMap((s) => [s.start === d && `${title(s.id)} starts`, s.end === d && `${title(s.id)} ends`]), goals.has(d) && "a goal", hard.has(d) && "hard sessions close together"].filter(Boolean).join(". ");
              return <button key={d} className={cx("z-1 min-h-0 min-w-0 rounded-md border-2 p-0", d === date ? "border-accent" : "border-transparent", "bg-transparent")} style={{ gridColumn: i + 1, gridRow: "1 / -1" }}
                aria-label={label} aria-pressed={d === date} aria-current={d === now ? "date" : undefined} onClick={() => setDate(d)} />;
            })}
            {days.map((d, i) => (
              <span key={d} className={cx("pointer-events-none flex items-center justify-center gap-0.5 pt-1.5 pb-1 text-sm", d.slice(0, 7) !== month.slice(0, 7) && "text-muted")} style={{ gridColumn: i + 1, gridRow: 1 }} aria-hidden="true">
                <span className={cx("grid h-6 min-w-6 place-items-center rounded-full", d === now && "bg-accent font-semibold text-on-accent")}>{Number(d.slice(8))}</span>
                {goals.has(d) && <Trophy size={13} className="text-warning" />}{hard.has(d) && <TriangleAlert size={13} className="text-warning" />}</span>
            ))}
            {lanes.map((s, lane) => {
              const starts = s.start >= monday;
              const ends = s.end !== null && s.end <= sunday;
              const first = starts ? days.indexOf(s.start) : 0;
              const final = ends ? days.indexOf(s.end!) : 6;
              return <span key={s.id} className={cx("pointer-events-none mb-0.5 truncate border-y border-line bg-panel px-1.5 text-[.6875rem]/4 text-ink", starts && "ml-1 rounded-l-full border-l-2 border-l-accent", ends && "mr-1 rounded-r-full border-r-2 border-r-accent")}
                style={{ gridColumn: `${first + 1} / ${final + 2}`, gridRow: lane + 2 }} aria-hidden="true">{title(s.id)}</span>;
            })}
            {days.map((d, i) => {
              const own = on(d);
              const shown = own.length > ROOM ? own.slice(0, ROOM - 1) : own;
              return <span key={d} className="pointer-events-none flex min-w-0 flex-wrap content-start justify-center gap-0.5 px-1 pt-0.5 pb-1.5 sm:flex-col sm:flex-nowrap sm:justify-start" style={{ gridColumn: i + 1, gridRow: lanes.length + 2 }} aria-hidden="true">
                {shown.map((item, n) => <span key={n} className={cx(CHIP, LOOK[item.state])}>{item.sport ? <SportIcon sport={item.sport} size={16} /> : <span className="sm:hidden">{item.name[0]}</span>}<span className="truncate max-sm:hidden">{item.name}</span></span>)}
                {own.length > shown.length && <span className="grid h-6 min-w-6 place-items-center text-xs text-muted">+{own.length - shown.length}</span>}
              </span>;
            })}
          </div>
        );
      })}
      <p className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-2 text-xs text-muted" aria-hidden="true">
        {(["done", "also", "missed", "planned"] as const).filter((state) => sessions.some((s) => s.state === state)).map((state) => <span key={state} className="flex items-center gap-1.5"><span className={cx("grid size-4 place-items-center rounded", LOOK[state])}>{(state === "done" || state === "also") && <Check size={12} />}</span>{SAYS[state]}</span>)}
        {hard.size > 0 && <span className="flex items-center gap-1.5"><TriangleAlert size={14} className="text-warning" />Hard sessions close together</span>}
        {[...goals].some((g) => g >= from && g <= to) && <span className="flex items-center gap-1.5"><Trophy size={14} className="text-warning" />Goal</span>}
      </p>
    </section>
  );
}
