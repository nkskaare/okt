import { Check, CircleCheck, Play } from "lucide-react";
import type { Definitions } from "../src/core/definitions.ts";
import { SportIcon } from "./SportIcon.tsx";
import { progress } from "../src/core/planned.ts";
import type { Dimensions, PlanSession, Session } from "../src/core/types.ts";
import { IconButton } from "./IconButton.tsx";
import { exercisesIn, planFacts, type Planned } from "./planning.ts";
import { showSets, title } from "./show.ts";
import { cx, hint, primary, tag } from "./ui.ts";

/** What the plan has for today, ready to start. */
export function Today({ items, dimensions, onStart }: { items: Planned[]; dimensions: Dimensions; onStart(item: Planned): void }) {
  if (!items.length) return null;
  return (
    <section className="grid w-full gap-3 bg-panel p-4" aria-labelledby="today">
      <div className="flex items-baseline justify-between gap-4"><h2 id="today">Today's plan</h2><a className="text-sm" href="#plan">See the week</a></div>
      <ul className="grid gap-3">{items.map((item) => (
        <li key={`${item.plan.plan}/${item.session.id}`} className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <span className="flex items-center gap-2"><SportIcon sport={item.session.sport} /><strong>{title(item.session.id)}</strong>{!item.date && <span className={tag}>next</span>}</span>
            <span className={cx(hint, "block")}>{[planFacts(item.session, dimensions), exercisesIn(item.session)].filter(Boolean).join(" · ")}</span>
          </div>
          {item.done ? <span className="flex shrink-0 items-center gap-1.5 text-sm text-accent"><CircleCheck size={18} aria-hidden="true" />Done</span>
            : <button className={cx(primary, "flex shrink-0 items-center gap-1.5")} aria-label={`Start ${title(item.session.id)}`} onClick={() => onStart(item)}><Play size={16} aria-hidden="true" />Start</button>}
        </li>
      ))}</ul>
    </section>
  );
}

/** What is left of the plan during a session. One tap logs a set as planned. */
export function PlanNow({ planned, session, definitions, dimensions, onDone }: {
  planned: PlanSession; session: Session; definitions: Definitions; dimensions: Dimensions; onDone(index: number): void;
}) {
  const steps = progress(planned, session);
  const left = steps.map((step, index) => ({ ...step, index })).filter(({ entry, done }) => done < entry.sets.length);
  const facts = planFacts(planned, dimensions);
  return (
    <section className="grid gap-2 bg-panel p-4" aria-label="The plan">
      <div><h2>{title(planned.id)}</h2>{facts && <p className={hint}>{facts}</p>}{planned.notes && <em className="block text-sm">{planned.notes}</em>}</div>
      {steps.length > 0 && !left.length && <p className="flex items-center gap-1.5 text-accent"><CircleCheck size={18} aria-hidden="true" />Everything planned is done.</p>}
      {left.length > 0 && <ul>{left.map(({ entry, done, index }) => (
        <li key={index} className="flex items-center justify-between gap-3 border-t border-line py-1">
          <div className="min-w-0"><span className="font-medium">{title(entry.exercise)}</span>{entry.tags?.map((t) => <span key={t} className={cx(tag, "ml-2")}>{t}</span>)}
            <span className={cx(hint, "block")}>{[entry.sets.length > 1 && `Set ${done + 1} of ${entry.sets.length}`, ...showSets([entry.sets[done]!], definitions.exercise(entry.exercise), dimensions)].filter(Boolean).join(" · ")}</span>
            {entry.notes && <em className="block text-sm">{entry.notes}</em>}</div>
          <IconButton icon={Check} look="outlined" label={`${title(entry.exercise)}, set ${done + 1} done as planned`} onClick={() => onDone(index)} />
        </li>
      ))}</ul>}
    </section>
  );
}
