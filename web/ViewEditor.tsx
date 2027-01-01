import { useState } from "react";
import { ArrowDown, ArrowUp, Check, Plus, X } from "lucide-react";
import type { Panel, View } from "../src/core/views.ts";
import { SportIcon } from "./SportIcon.tsx";
import { Labelled } from "./Editor.tsx";
import { IconButton } from "./IconButton.tsx";
import { title } from "./show.ts";
import { sportName } from "./sports.ts";
import { cx, hint, primary, quiet, section } from "./ui.ts";
import { newId, PANELS } from "./views.ts";

/** Those that would be the same twice. */
const ONCE: Panel["kind"][] = ["totals", "usual", "pace", "readings"];

const PILL = "relative flex min-h-11 items-center gap-1.5 rounded-full border border-muted pr-4 pl-3 has-checked:border-accent has-checked:bg-accent has-checked:text-on-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-accent";

export function ViewEditor({ view, sports, onSave, onCancel, onDelete, onMove }: {
  view: View; sports: string[]; onSave(view: View): void; onCancel(): void;
  /** Left out where it cannot be done. */
  onDelete?(): void; onMove?(by: 1 | -1): void;
}) {
  const [draft, setDraft] = useState(view);
  const change = (patch: Partial<View>) => setDraft({ ...draft, ...patch });
  const { panels } = draft;
  const swap = (i: number) => change({ panels: panels.with(i, panels[i + 1]!).with(i + 1, panels[i]!) });
  const kinds = (Object.keys(PANELS) as Panel["kind"][]).filter((k) => !ONCE.includes(k) || !panels.some((p) => p.kind === k));
  const known = [...new Set([...sports, ...view.sports])];
  return (
    <form className="grid gap-6" onSubmit={(e) => { e.preventDefault(); onSave({ ...draft, name: draft.name.trim() }); }}>
      <section className={section}>
        <h2>{view.name ? `Change ${view.name}` : "New view"}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Labelled label="Name"><input required maxLength={40} pattern=".*\S.*" value={draft.name} onChange={(e) => change({ name: e.target.value })} /></Labelled>
          <Labelled label="Add up per"><select value={draft.bucket ?? ""} onChange={(e) => change({ bucket: (e.target.value || undefined) as View["bucket"] })}>
            <option value="">Week, or month for long periods</option><option value="week">Week</option><option value="month">Month</option>
          </select></Labelled>
        </div>
      </section>
      <fieldset className={section}>
        <legend className="float-left font-semibold">Sports</legend>
        <div className="clear-left flex flex-wrap gap-2">{known.map((sport) => (
          <label key={sport} className={PILL}><input type="checkbox" className="absolute inset-0 size-full cursor-pointer opacity-0" checked={draft.sports.includes(sport)}
            onChange={(e) => change({ sports: e.target.checked ? [...draft.sports, sport] : draft.sports.filter((s) => s !== sport) })} />
            {draft.sports.includes(sport) ? <Check size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}<SportIcon sport={sport} size={18} />{sportName(sport)}</label>
        ))}</div>
        <p className={hint}>{draft.sports.length ? "Only sessions of the sports you chose." : "None chosen, so all sessions are shown."}</p>
      </fieldset>
      <section className={section}>
        <h2>Shown, from the top</h2>
        {panels.length === 0 && <p className={hint}>Nothing yet.</p>}
        <ul>{panels.map((p, i) => (
          <li key={p.id} className="flex items-center gap-1 border-b border-line">
            <span className="min-w-0 flex-1">{PANELS[p.kind]}{p.kind === "exercise" && p.exercise && <small> {title(p.exercise)}</small>}</span>
            <IconButton icon={ArrowUp} size={18} label={`Move ${PANELS[p.kind]} up`} disabled={i === 0} onClick={() => swap(i - 1)} />
            <IconButton icon={ArrowDown} size={18} label={`Move ${PANELS[p.kind]} down`} disabled={i === panels.length - 1} onClick={() => swap(i)} />
            <IconButton icon={X} size={18} label={`Remove ${PANELS[p.kind]}`} onClick={() => change({ panels: panels.filter((q) => q !== p) })} />
          </li>
        ))}</ul>
        <select className="sm:w-auto sm:justify-self-start" aria-label="Add a chart" value="" disabled={panels.length >= 50} onChange={(e) => change({ panels: [...panels, { id: newId(), kind: e.target.value as Panel["kind"] }] })}>
          <option value="" disabled>Add…</option>{kinds.map((k) => <option key={k} value={k}>{PANELS[k]}</option>)}
        </select>
        <p className={hint}>What each chart shows, such as which exercise, is chosen on the chart itself.</p>
      </section>
      <div className="flex flex-wrap items-center gap-2">
        <button className={primary}>Save view</button>
        <button type="button" onClick={onCancel}>Cancel</button>
        {onMove && <><button type="button" className={quiet} onClick={() => onMove(-1)}>Move tab left</button><button type="button" className={quiet} onClick={() => onMove(1)}>Move tab right</button></>}
        {onDelete && <button type="button" className={cx(quiet, "text-error")} onClick={() => confirm(`Delete the view ${view.name}? Your sessions are not affected.`) && onDelete()}>Delete view</button>}
      </div>
    </form>
  );
}
