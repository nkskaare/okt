import { useEffect, useState } from "react";
import { CircleCheck } from "lucide-react";
import { calendar, editions, lastDate, type Brief } from "../src/core/plans.ts";
import { api, timeZone } from "./api.ts";
import { Month } from "./Month.tsx";
import { Clashes } from "./PlanEditor.tsx";
import { DayPlan, useSaver, type DayProps, type PlanProps } from "./PlanDay.tsx";
import { briefName, day, today } from "./planning.ts";
import { title } from "./show.ts";
import { SportIcon } from "./SportIcon.tsx";
import { Facts } from "./Summary.tsx";
import { cx, heading, hint, page, quiet, section } from "./ui.ts";

/** All plans and everything logged, by month. `recent` is shown until every session is here. */
export function CalendarPage({ recent, ...props }: PlanProps & { recent: Brief[] }) {
  const { overview, run } = props;
  const [date, setDate] = useState(today);
  const [all, setAll] = useState<Brief[] | null>(null);
  useEffect(() => void run("Loading", async () => setAll(await api.briefs())), [run]);
  const { save, undone } = useSaver(props);
  const briefs = all ?? recent;
  return (
    <main className={cx(page, "grid max-w-184 grid-cols-1 gap-4")}>
      <h1>Calendar</h1>
      {undone}
      <Month plans={overview.plans} briefs={briefs} date={date} setDate={setDate} />
      <ChosenDay key={date} {...props} briefs={briefs} date={date} setDate={setDate} save={save} />
    </main>
  );
}

/** With everything a day in the plan can do. */
function ChosenDay({ briefs, ...props }: DayProps & { briefs: Brief[] }) {
  const { overview: { plans, dimensions }, date } = props;
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const { items, others } = calendar(plans.map((p) => editions(p, timeZone)), briefs, date, date);
  return (
    <section className={section} aria-label="Day">
      <div className={heading}><h2>{date === today() ? "Today, " : ""}{day(date, { weekday: "long", day: "numeric", month: "long" })}</h2>{plans.length > 0 && <button className={quiet} aria-expanded={adding} onClick={() => setAdding(!adding)}>{adding ? "Close" : "Plan a session"}</button>}</div>
      {date >= today() && <Clashes plans={plans.map((p) => p.plan)} from={date} to={date} />}
      {(!others.length || items.length > 0 || adding || plans.some(({ plan }) => plan.start === date || lastDate(plan) === date)) && <DayPlan {...props} items={items} selected={selected} setSelected={setSelected} adding={adding} onAdded={() => setAdding(false)} />}
      {others.length > 0 && <ul className="grid gap-2" aria-label="Also done">{others.map((b) => (
        <li key={b.id} className="flex items-center justify-between gap-3">
          <div className="min-w-0"><a className="flex items-center gap-2 font-medium" href={`#session/${b.id}`}><SportIcon sport={b.sport} size={18} />{briefName(b)}</a>
            <Facts session={{ id: b.id, start: b.date, ...(b.place && { place: b.place }), ...(b.duration !== undefined && { duration: b.duration }), ...(b.effort !== undefined && { effort: b.effort }) }} dimensions={dimensions} />
            {b.planned && <p className={hint}>From {title(b.planned.split("/")[0]!)}</p>}</div>
          <span className="flex shrink-0 items-center gap-1 text-sm text-accent"><CircleCheck size={18} aria-hidden="true" />Done</span>
        </li>
      ))}</ul>}
    </section>
  );
}
