import { useId, useMemo, useState, type ReactNode } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import type { Alias, Dimensions, Effort, Entry, ExerciseEntry, Field, PerformedSet, Sensor, Session, Value } from "../src/core/types.ts";
import type { Definitions } from "../src/core/definitions.ts";
import { SportIcon } from "./SportIcon.tsx";
import { asTag, repeatOf } from "../src/core/sets.ts";
import { dimensionOf, formatAmount, parseAmount } from "../src/core/units.ts";
import { startOf } from "../src/core/time.ts";
import { suggestExercises, type ExerciseChoice } from "./exercises.ts";
import { IconButton } from "./IconButton.tsx";
import { showDay, SIDES, title, unitName, words } from "./show.ts";
import { packName, sportName } from "./sports.ts";
import { Entries, Facts } from "./Summary.tsx";
import { cx, fields as fieldGrid, heading, quiet } from "./ui.ts";

const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Set a key, or remove it when the value is unknown. */
export function withKey<T extends object>(object: T, key: string, value: unknown): T {
  const { [key]: _, ...rest } = object as Record<string, unknown>;
  return (value === undefined || value === "" ? rest : { ...object, [key]: value }) as T;
}
export const replaceAt = <T,>(items: T[], index: number, item: T | null) => items.flatMap((x, i) => (i !== index ? [x] : item === null ? [] : [item]));

interface AmountProps {
  value: number | string | undefined;
  dimension: string;
  showAs?: string;
  dimensions: Dimensions;
  label: string;
  placeholder?: string;
  onChange(value: number | undefined): void;
}
/** Shows an amount in its everyday unit and passes it on in the stored one. */
export function AmountInput({ value, dimension, showAs, dimensions, label, placeholder = "–", onChange }: AmountProps) {
  const shown = typeof value === "number" ? formatAmount(value, dimension, showAs, dimensions) : { text: value ?? "", unit: "" };
  const [text, setText] = useState<string | null>(null);
  const change = (next: string) => {
    setText(next);
    if (!next.trim()) return onChange(undefined);
    try {
      onChange(parseAmount(next, dimension, showAs ?? "", dimensions));
    } catch {
      // Not a number yet. Passed on as it is, the server refuses to save it.
      onChange(next as unknown as number);
    }
  };
  return (
    <input inputMode={dimension === "time" ? "text" : "decimal"} aria-label={label} placeholder={placeholder}
      aria-invalid={typeof value === "string"} value={text ?? shown.text} onChange={(e) => change(e.target.value)} onBlur={() => setText(null)} />
  );
}

export function ValueInput({ spec, value, label, definitions, dimensions, onChange }: {
  spec: Field; value: Value | undefined; label: string; definitions: Definitions; dimensions: Dimensions; onChange(value: Value | undefined): void;
}) {
  if (typeof spec === "object" && spec.dimension === "label") return <Choice label={label} value={value as string} options={spec.values!} onChange={onChange} />;
  if (typeof spec === "object" && spec.dimension === "level") {
    const others = definitions.packs.flatMap((p) => Object.keys(p.scales ?? {}).map((s) => `${p.pack}/${s}`)).filter((id) => id !== spec.scale);
    const current = value === undefined ? "" : JSON.stringify(typeof value === "object" ? [value.scale, value.level] : [spec.scale, value]);
    return (
      <select aria-label={label} value={current} onChange={(e) => {
        if (!e.target.value) return onChange(undefined);
        const [scale, level] = JSON.parse(e.target.value) as [string, string];
        onChange(scale === spec.scale ? level : { scale, level });
      }}>
        <option value="">–</option>
        {[spec.scale!, ...others].map((id) => (
          <optgroup key={id} label={title(id)}>
            {definitions.scale(id)?.levels.map((level) => <option key={level} value={JSON.stringify([id, level])}>{level}</option>)}
          </optgroup>
        ))}
      </select>
    );
  }
  return <AmountInput value={value as number} dimension={dimensionOf(spec)} showAs={typeof spec === "object" ? spec.show_as : undefined} dimensions={dimensions} label={label} onChange={onChange} />;
}

const Choice = ({ label, value, options, onChange }: { label: string; value: string | undefined; options: string[]; onChange(value: string | undefined): void }) => (
  <select aria-label={label} value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)}>
    <option value="">–</option>
    {options.map((o) => <option key={o}>{o}</option>)}
  </select>
);

export const Labelled = ({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) => (
  <label className={cx("block min-w-0", wide && "col-span-full")}><span className="block text-xs text-muted">{label}</span>{children}</label>
);

interface Shared {
  definitions: Definitions;
  dimensions: Dimensions;
  /** Tags used before, the most used first. */
  knownTags: string[];
}

/** Changes one exercise, which may be inside a superset. Null removes it. */
function replaceIn(entries: Entry[], [index, ...rest]: number[], next: Entry | null): Entry[] {
  const entry = entries[index!]!;
  if (!rest.length || !("group" in entry)) return replaceAt(entries, index!, next);
  const group = replaceIn(entry.group, rest, next) as ExerciseEntry[];
  return replaceAt(entries, index!, group.length ? { group } : null);
}

const DONE = "text-accent";

export const CHIP = "flex min-h-9 items-center gap-1 rounded-full px-3 py-0 text-sm";
/** Any word can be a tag. Earlier ones are one tap away. */
function Tags({ name, tags, known, onChange }: { name: string; tags: string[]; known: string[]; onChange(tags: string[]): void }) {
  const [text, setText] = useState("");
  const add = (what: string) => {
    const tag = asTag(what);
    setText("");
    if (tag && !tags.includes(tag)) onChange([...tags, tag]);
  };
  return (
    <div className="col-span-full" role="group" aria-label={`${name}, tags`}>
      <span className="block text-xs text-muted">Tags</span>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        {tags.map((t) => <button key={t} type="button" className={cx(CHIP, "border-accent bg-accent text-on-accent")} aria-label={`Remove tag ${t}`} onClick={() => onChange(tags.filter((x) => x !== t))}>{t}<X size={14} aria-hidden="true" /></button>)}
        {[...new Set([...known, "warmup"])].filter((t) => !tags.includes(t)).slice(0, 6).map((t) => (
          <button key={t} type="button" className={cx(CHIP, "border-line bg-transparent text-muted")} aria-label={`Add tag ${t}`} onClick={() => add(t)}><Plus size={14} aria-hidden="true" />{t}</button>
        ))}
        {/* Leaving the field adds the tag too, so one that was typed is never lost. */}
        <input className="min-h-9 w-32! py-0 text-sm" aria-label="New tag" placeholder="New tag" enterKeyHint="done" autoCapitalize="none" value={text}
          onChange={(e) => (e.target.value.endsWith(",") ? add(e.target.value.slice(0, -1)) : setText(e.target.value))}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(text); } }} onBlur={() => add(text)} />
      </div>
    </div>
  );
}
const HEAD = "text-left text-xs font-normal whitespace-nowrap text-muted";

function ExerciseEditor({ entry, onChange, onDone, definitions, dimensions, knownTags }: Shared & { entry: ExerciseEntry; onChange(entry: ExerciseEntry | null): void; onDone(): void }) {
  const exercise = definitions.exercise(entry.exercise);
  const fields = Object.entries(exercise?.fields ?? {});
  const setSets = (sets: PerformedSet[]) => onChange(sets.length ? { ...entry, sets } : null);
  const name = title(entry.exercise);
  const timed = entry.sets.some((s) => "end" in s);
  return (
    <section className="grid min-w-0 grid-cols-1 gap-2 border-y border-line py-3" aria-label={name}>
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3>{exercise ? name : `${name}: unknown exercise`}</h3>
          {entry.heard && <q className="text-sm text-muted">{entry.heard}</q>}
        </div>
        <div className="whitespace-nowrap">
          <IconButton icon={Trash2} size={18} className="text-muted" label={`Remove ${name}`} onClick={() => onChange(null)} />
          <IconButton icon={Check} className={DONE} label={`Done with ${name}`} onClick={onDone} />
        </div>
      </header>
      <div className="overflow-x-auto">
        <table className="-mx-1 border-separate border-spacing-1 [&_input]:w-22 [&_select]:w-auto [&_select]:min-w-22">
          <thead>
            <tr>
              <th />
              {fields.map(([field, spec]) => <th className={HEAD} key={field}>{title(field)} <small>{unitName(spec, dimensions)}</small></th>)}
              <th className={HEAD}>Side</th>
              <th className={HEAD}>Rest after <small>min:s</small></th>
              {timed && <th className={HEAD}>Finished</th>}
              <th />
            </tr>
          </thead>
          <tbody>
            {entry.sets.map((set, i) => {
              const change = (field: string) => (value: Value | undefined) => setSets(replaceAt(entry.sets, i, withKey(set, field, value)));
              return (
                <tr key={i}>
                  <th className="font-normal text-muted">{i + 1}</th>
                  {fields.map(([field, spec]) => (
                    <td key={field}><ValueInput spec={spec} value={set[field]} label={`${name}, set ${i + 1}, ${words(field)}`} definitions={definitions} dimensions={dimensions} onChange={change(field)} /></td>
                  ))}
                  <td><Choice label={`${name}, set ${i + 1}, side`} value={set.side as string} options={SIDES} onChange={change("side")} /></td>
                  <td><AmountInput label={`${name}, set ${i + 1}, rest after`} value={set.rest as number} dimension="time" dimensions={dimensions} onChange={change("rest")} /></td>
                  {timed && <td><input type="time" step={1} className="w-40!" aria-label={`${name}, set ${i + 1}, finished`} value={String(set.end ?? "").slice(11, 19)} disabled={!set.end}
                    onChange={(e) => change("end")(e.target.value && startOf(String(set.end).slice(0, 10), e.target.value, timeZone))} /></td>}
                  <td><button className={quiet} aria-label={`Remove set ${i + 1} of ${name}`} onClick={() => setSets(replaceAt(entry.sets, i, null))}>×</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <button className={cx(quiet, "justify-self-start")} onClick={() => setSets([...entry.sets, repeatOf(entry.sets.at(-1)!)])}>+ Same set again</button>
      <div className={fieldGrid}>
        <Tags name={name} tags={entry.tags ?? []} known={knownTags} onChange={(tags) => onChange(withKey(entry, "tags", tags.length ? tags : undefined))} />
        <Labelled label="Notes" wide><input value={entry.notes ?? ""} onChange={(e) => onChange(withKey(entry, "notes", e.target.value))} /></Labelled>
      </div>
    </section>
  );
}

/** Finds an exercise in the packs while you type. The list is part of the page, so a keyboard on the screen does not cover it. */
export function AddExercise({ definitions, sport, onAdd, className }: { className?: string; definitions: Definitions; sport: string | undefined; onAdd(exercise: string): void }) {
  const listId = useId();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const found = useMemo(() => (open ? suggestExercises(text, definitions.packs, sport) : []), [open, text, definitions, sport]);
  const add = ({ id }: ExerciseChoice) => {
    setText("");
    setOpen(false);
    onAdd(id);
  };
  const go = (to: number) => {
    setAt(to);
    document.getElementById(`${listId} ${to}`)?.scrollIntoView({ block: "nearest" });
  };
  return (
    <div>
      <input className={className} role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list" aria-activedescendant={open && found.length ? `${listId} ${at}` : undefined}
        placeholder="Add an exercise by hand" aria-label="Add an exercise by hand" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="done" value={text}
        onFocus={() => { setOpen(true); setAt(0); }} onBlur={() => setOpen(false)} onClick={() => setOpen(true)}
        onChange={(e) => { setText(e.target.value); setOpen(true); setAt(0); document.getElementById(listId)?.scrollTo(0, 0); }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Escape") setOpen(false);
          else if (e.key === "ArrowDown" && !open) setOpen(true);
          else if (e.key === "ArrowDown" && found.length) go((at + 1) % found.length);
          else if (e.key === "ArrowUp" && found.length) go((at - 1 + found.length) % found.length);
          else if (e.key === "Enter") { if (open && found[at] && (text.trim() || at > 0)) { e.currentTarget.blur(); add(found[at]); } }
          else return;
          e.preventDefault();
        }} />
      {open && (
        // Pressing in the list must not take the focus from the field, which would close it.
        <div onMouseDown={(e) => e.preventDefault()} className="mt-1 rounded border border-line bg-background">
          <ul id={listId} role="listbox" aria-label="Exercises" className="max-h-66 overflow-y-auto overscroll-contain">{found.map((choice, i) => (
            <li key={choice.id} id={`${listId} ${i}`} role="option" aria-selected={i === at} className={cx("cursor-pointer border-b border-line px-3 py-2 last:border-0", i === at && "bg-panel")} onClick={() => { (document.activeElement as HTMLElement | null)?.blur(); add(choice); }}>
              <span className="flex items-baseline justify-between gap-3"><span className="font-medium">{title(choice.id)}</span><small className="shrink-0">{packName(choice.pack)}</small></span>
              {choice.description && <small className="block truncate">{choice.description}</small>}
            </li>
          ))}</ul>
          {!found.length && <p className="px-3 py-2 text-sm text-muted">No exercise in your packs fits that. You can turn on more packs, or make your own exercise, under Settings.</p>}
        </div>
      )}
    </div>
  );
}

const OPEN_EYES = "M9 9.5h.01M15 9.5h.01";
/** 😌🙂😁😬😮, drawn to match the other icons. */
const FACES = [
  "M6.75 10q1.25 1.25 2.5 0M14.75 10q1.25 1.25 2.5 0M9.5 15q2.5 1 5 0",
  `${OPEN_EYES}M9 14.25q3 1.75 6 0`,
  "M6.75 9.75q1.25-2 2.5 0M14.75 9.75q1.25-2 2.5 0M6.5 12.75h11a5.5 5.5 0 0 1-11 0ZM7.25 15.25h9.5",
  `${OPEN_EYES}M8.5 12.75h7a1.5 1.5 0 0 1 1.5 1.5v1.25a1.5 1.5 0 0 1-1.5 1.5h-7a1.5 1.5 0 0 1-1.5-1.5v-1.25a1.5 1.5 0 0 1 1.5-1.5ZM10.35 12.75v4.25M13.65 12.75v4.25`,
  `${OPEN_EYES}M12 12.75a2.25 2.5 0 0 1 0 5a2.25 2.5 0 0 1 0-5Z`,
];
/** How hard the session felt. Tapping the chosen one again clears it. */
function EffortPicker({ value, steps, onChange }: { value: Effort | undefined; steps: string[]; onChange(value: Effort | undefined): void }) {
  return (
    <div role="group" aria-label="Effort">
      <span className="block text-xs text-muted">How hard was it?</span>
      <div className="mt-1 grid grid-cols-5 gap-1.5">
        {steps.map((step, i) => {
          const chosen = value === i + 1;
          return (
            <button key={step} type="button" aria-pressed={chosen} onClick={() => onChange(chosen ? undefined : i + 1 as Effort)}
              className={cx("grid min-w-0 justify-items-center gap-1 px-0 py-2 text-xs", chosen ? "border-accent bg-accent font-semibold text-on-accent" : "border-line bg-transparent text-muted")}>
              <svg viewBox="0 0 24 24" className="size-8 fill-none stroke-current stroke-[1.5]" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d={FACES[i]} /></svg>{step}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The session as a summary. A pencil opens one part of it for editing at a time. */
export function SessionEditor({ session, aliases, onChange, onAliases, bodyMass, lastBodyMass, onBodyMass, ...shared }: Shared & {
  session: Session; aliases: Alias[]; onChange(session: Session): void; onAliases(aliases: Alias[]): void;
  /** Body weight, which is saved as a reading and not in the session. */
  bodyMass?: number;
  /** What the session uses when none is given. */
  lastBodyMass?: number;
  onBodyMass(value: number | undefined): void;
}) {
  const { definitions, dimensions } = shared;
  /** "session", or where an exercise is: "2", or "2.0" in a superset. */
  const [editing, setEditing] = useState<string | null>(!session.sport && !session.entries ? "session" : null);
  const set = (key: string) => (value: unknown) => onChange(withKey(session, key, value));
  const [date, time] = [session.start.slice(0, 10), session.start.slice(11, 16)];
  const setStart = (d: string, t: string) => d && onChange({ ...session, start: startOf(d, t, timeZone) });
  const entries = session.entries ?? [];
  const setEntries = (next: Entry[]) => onChange(withKey(session, "entries", next.length ? next : undefined));
  const sensors = session.sensors ?? [];
  const setSensors = (next: Sensor[]) => onChange(withKey(session, "sensors", next.length ? next : undefined));

  return (
    <>
      {editing !== "session" ? (
        <header>
          <div className={heading}>
            <div><h2 className="flex items-center gap-2"><SportIcon sport={session.sport} size={22} />{session.sport ? sportName(session.sport) : "Session"}</h2><time className="block text-sm text-muted" dateTime={session.start}>{showDay(session.start)}</time></div>
            <IconButton icon={Pencil} size={18} className="text-muted" label="Edit session" onClick={() => setEditing("session")} />
          </div>
          <Facts session={withKey(withKey(session, "effort", undefined), "notes", undefined)} bodyMass={bodyMass} dimensions={dimensions} />
        </header>
      ) : (
      <section className="grid min-w-0 grid-cols-1 gap-2 border-y border-line py-3" aria-label="Session">
        <header className="flex items-start justify-between"><h2>Session</h2><IconButton icon={Check} className={DONE} label="Done with session" onClick={() => setEditing(null)} /></header>
        <div className={fieldGrid}>
          <Labelled label="Date"><input type="date" required value={date} onChange={(e) => setStart(e.target.value, time)} /></Labelled>
          <Labelled label="Start"><input type="time" value={time} onChange={(e) => setStart(date, e.target.value)} /></Labelled>
          <Labelled label="Sport"><input value={session.sport ?? ""} onChange={(e) => set("sport")(e.target.value)} /></Labelled>
          <Labelled label="Place"><input value={session.place ?? ""} onChange={(e) => set("place")(e.target.value)} /></Labelled>
          <Labelled label="Whole session min:s"><AmountInput label="Whole session" value={session.duration} dimension="time" dimensions={dimensions} onChange={set("duration")} /></Labelled>
          <Labelled label="Body weight kg"><AmountInput label="Body weight" value={bodyMass} dimension="body_mass" dimensions={dimensions} placeholder={lastBodyMass === undefined ? undefined : `${formatAmount(lastBodyMass, "body_mass", undefined, dimensions).text}, as before`} onChange={onBodyMass} /></Labelled>
          {sensors.map((s, i) => !s.file && (
            <fieldset className="min-w-0 [&>input]:w-[48%] [&>input+input]:ml-[4%]" key={i}>
              <legend className="text-xs text-muted">{title(s.dimension)}, average and max</legend>
              {(["average", "max"] as const).map((key) => (
                <AmountInput key={key} label={`${title(s.dimension)}, ${key}`} value={s[key]} dimension={s.dimension} dimensions={dimensions} onChange={(v) => {
                  const next = withKey(s, key, v);
                  setSensors(replaceAt(sensors, i, next.average === undefined && next.max === undefined ? null : next));
                }} />
              ))}
            </fieldset>
          ))}
          {[...new Set(sensors.flatMap((s) => s.file ?? []))].map((file) => (
            <p className="col-span-full" key={file}>
              Watch file: {sensors.filter((s) => s.file === file).map((s) => words(s.dimension)).join(", ")}.{" "}
              <button className={quiet} onClick={() => setSensors(sensors.filter((s) => s.file !== file))}>Remove file</button>
            </p>
          ))}
          {!sensors.some((s) => s.dimension === "heart_rate") && (
            <Labelled label="Average heart rate"><AmountInput label="Average heart rate" value={undefined} dimension="heart_rate" dimensions={dimensions}
              onChange={(average) => average !== undefined && setSensors([...sensors, { dimension: "heart_rate", average }])} /></Labelled>
          )}
        </div>
      </section>
      )}

      <EffortPicker value={session.effort} steps={dimensions.effort!.steps!} onChange={set("effort")} />
      <Labelled label="Notes"><textarea rows={2} value={session.notes ?? ""} onChange={(e) => set("notes")(e.target.value)} /></Labelled>

      <Entries<ExerciseEntry> entries={entries} {...shared} onEdit={setEditing} editor={(entry, path) => path === editing && (
        <ExerciseEditor {...shared} entry={entry} onDone={() => setEditing(null)} onChange={(next) => {
          setEntries(replaceIn(entries, path.split(".").map(Number), next));
          if (!next) setEditing(null);
        }} />
      )} />

      <AddExercise definitions={definitions} sport={session.sport} onAdd={(exercise) => { setEntries([...entries, { exercise, sets: [{}] }]); setEditing(String(entries.length)); }} />

      {aliases.map((a, i) => (
        <p className="text-sm" key={a.name}>
          From now on, “{a.name}” means {words(a.exercise)}. <button className={quiet} onClick={() => onAliases(replaceAt(aliases, i, null))}>Do not remember</button>
        </p>
      ))}
    </>
  );
}
