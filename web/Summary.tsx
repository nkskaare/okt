import type { ReactNode } from "react";
import { Pencil } from "lucide-react";
import type { Definitions } from "../src/core/definitions.ts";
import type { Dimensions, ExerciseEntry, PlanExerciseEntry, Session } from "../src/core/types.ts";
import { formatAmount } from "../src/core/units.ts";
import { IconButton } from "./IconButton.tsx";
import { showRest, showSensor, showSets, title, words } from "./show.ts";
import { cx, error, hint, tag } from "./ui.ts";

/** An amount with its unit. What was typed and is not a number yet is shown as it is. */
const amount = (value: number, dimension: string, dimensions: Dimensions) => {
  if (typeof value !== "number") return String(value);
  const { text, unit } = formatAmount(value, dimension, undefined, dimensions);
  return dimension === "time" ? text : `${text} ${unit}`;
};

/** Everything about a session but its exercises, on one line, and its notes. */
export function Facts({ session, bodyMass, dimensions }: { session: Session; bodyMass?: number; dimensions: Dimensions }) {
  const facts = [
    session.planned && `planned as ${words(session.planned)}`,
    session.place,
    session.duration !== undefined && amount(session.duration, "time", dimensions),
    session.effort !== undefined && ["effort", session.effort, dimensions.effort?.steps?.[session.effort - 1]].filter(Boolean).join(" "),
    bodyMass !== undefined && `body weight ${amount(bodyMass, "body_mass", dimensions)}`,
    ...(session.sensors ?? []).map((s) => showSensor(s, dimensions)),
    session.sensors?.some((s) => s.file) && "watch file",
  ].filter(Boolean);
  return (
    <>
      {facts.length > 0 && <p className={hint}>{facts.join(" · ")}</p>}
      {session.notes && <em className="block text-sm">{session.notes}</em>}
    </>
  );
}

/** The exercises of a session as text. With `onEdit` each has a pencil, and `editor` takes the place of the one being edited. */
type Tree<T> = T | { group: Tree<T>[] };
export function Entries<T extends ExerciseEntry | PlanExerciseEntry>({ entries, definitions, dimensions, onEdit, editor }: {
  entries: Tree<T>[]; definitions: Definitions; dimensions: Dimensions; onEdit?(path: string): void; editor?(entry: T, path: string): ReactNode;
}) {
  const list = (items: Tree<T>[], prefix: string) => <ul className={onEdit ? "grid gap-3" : "grid gap-1.5"}>{items.map((e, i) => show(e, `${prefix}${i}`))}</ul>;
  const show = (entry: Tree<T>, path: string) => {
    if ("group" in entry) return <li key={path} className="grid min-w-0 gap-2 border-l-2 border-muted pl-3"><span className={cx(tag, "justify-self-start")}>Superset</span>{list(entry.group, `${path}.`)}</li>;
    const edited = editor?.(entry, path);
    if (edited) return <li key={path} className="min-w-0">{edited}</li>;
    const exercise = definitions.exercise(entry.exercise);
    const lines = showSets(entry.sets, exercise, dimensions).filter(Boolean);
    const rest = showRest(entry.sets, dimensions);
    return (
      <li key={path} className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <strong>{title(entry.exercise)}</strong>{entry.tags?.map((t) => <span className={cx(tag, "ml-2")} key={t}>{t}</span>)}
          {!exercise && <span className={cx(error, "block")}>Unknown exercise</span>}
          <span className="flex flex-wrap gap-x-4">{lines.map((line, i) => <span key={i}>{line}</span>)}{onEdit && !lines.length && <span className="text-muted">No numbers</span>}</span>
          {rest && <small className="block">{rest}</small>}
          {entry.notes && <em className="block text-sm">{entry.notes}</em>}
        </div>
        {onEdit && <IconButton icon={Pencil} size={18} className="text-muted" label={`Edit ${title(entry.exercise)}`} onClick={() => onEdit(path)} />}
      </li>
    );
  };
  return list(entries, "");
}
