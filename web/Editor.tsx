import { useId, useState, type ReactNode } from "react";
import type { Alias, Dimensions, Entry, ExerciseEntry, Field, PerformedSet, Sensor, Session, Value } from "../src/core/types.ts";
import type { Definitions } from "../src/core/definitions.ts";
import { dimensionOf, formatAmount, parseAmount } from "../src/core/units.ts";
import { startOf } from "../src/core/time.ts";
import { title, words } from "./show.ts";

const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Set a key, or remove it when the value is unknown. */
function withKey<T extends object>(object: T, key: string, value: unknown): T {
  const { [key]: _, ...rest } = object as Record<string, unknown>;
  return (value === undefined || value === "" ? rest : { ...object, [key]: value }) as T;
}
const replaceAt = <T,>(items: T[], index: number, item: T | null) => items.flatMap((x, i) => (i !== index ? [x] : item === null ? [] : [item]));

interface AmountProps {
  value: number | string | undefined;
  dimension: string;
  showAs?: string;
  dimensions: Dimensions;
  label: string;
  onChange(value: number | undefined): void;
}
/** Shows an amount in its everyday unit and passes it on in the stored one. */
export function AmountInput({ value, dimension, showAs, dimensions, label, onChange }: AmountProps) {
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
    <input className="amount" inputMode={dimension === "time" ? "text" : "decimal"} aria-label={label} placeholder="–"
      aria-invalid={typeof value === "string"} value={text ?? shown.text} onChange={(e) => change(e.target.value)} onBlur={() => setText(null)} />
  );
}

/** A column heading, with the unit that is typed. */
function unitLabel(spec: Field, dimensions: Dimensions): string {
  const showAs = typeof spec === "object" ? spec.show_as : undefined;
  if (dimensionOf(spec) === "time" && !showAs) return "min:s";
  const unit = showAs ?? Object.keys(dimensions[dimensionOf(spec)]?.units ?? {})[0] ?? "";
  return unit === "per_min" ? "/min" : unit;
}

function ValueInput({ spec, value, label, definitions, dimensions, onChange }: {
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
  <label className={wide ? "field wide" : "field"}><span>{label}</span>{children}</label>
);

/** Optional fields. Folded away only while empty, so nothing is saved unseen. */
function More({ label, filled, children }: { label: string; filled: boolean; children: ReactNode }) {
  const [opened, setOpened] = useState(false);
  return (
    <details open={opened || filled} onToggle={(e) => setOpened(e.currentTarget.open)}>
      <summary>{label}</summary>
      <div className="fields">{children}</div>
    </details>
  );
}
const has = (object: object, ...keys: string[]) => keys.some((k) => k in object);

interface Shared {
  definitions: Definitions;
  dimensions: Dimensions;
}

function EntryEditor({ entry, onChange, ...shared }: Shared & { entry: Entry; onChange(entry: Entry | null): void }) {
  if ("group" in entry) {
    return (
      <div className="group">
        <span className="tag">Superset</span>
        {entry.group.map((e, i) => (
          <EntryEditor key={i} {...shared} entry={e} onChange={(next) => {
            const group = replaceAt(entry.group, i, next);
            onChange(group.length ? { group } : null);
          }} />
        ))}
      </div>
    );
  }
  return <ExerciseEditor entry={entry} onChange={onChange} {...shared} />;
}

function ExerciseEditor({ entry, onChange, definitions, dimensions }: Shared & { entry: ExerciseEntry; onChange(entry: Entry | null): void }) {
  const exercise = definitions.exercise(entry.exercise);
  const fields = Object.entries(exercise?.fields ?? {});
  const setSets = (sets: PerformedSet[]) => onChange(sets.length ? { ...entry, sets } : null);
  const name = title(entry.exercise);
  const warmup = entry.tags?.includes("warmup") ?? false;
  return (
    <section className="entry" aria-label={name}>
      <header>
        <div>
          <h3>{exercise ? name : `${name}: unknown exercise`}</h3>
          {entry.heard && <q>{entry.heard}</q>}
        </div>
        <button className="quiet" onClick={() => onChange(null)} aria-label={`Remove ${name}`}>Remove</button>
      </header>
      <div className="sets">
        <table>
          <thead>
            <tr>
              <th />
              {fields.map(([field, spec]) => <th key={field}>{title(field)} <small>{unitLabel(spec, dimensions)}</small></th>)}
              <th>Side</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {entry.sets.map((set, i) => {
              const change = (field: string) => (value: Value | undefined) => setSets(replaceAt(entry.sets, i, withKey(set, field, value)));
              return (
                <tr key={i}>
                  <th>{i + 1}</th>
                  {fields.map(([field, spec]) => (
                    <td key={field}><ValueInput spec={spec} value={set[field]} label={`${name}, set ${i + 1}, ${words(field)}`} definitions={definitions} dimensions={dimensions} onChange={change(field)} /></td>
                  ))}
                  <td><Choice label={`${name}, set ${i + 1}, side`} value={set.side as string} options={["left", "right", "both"]} onChange={change("side")} /></td>
                  <td><button className="quiet" aria-label={`Remove set ${i + 1} of ${name}`} onClick={() => setSets(replaceAt(entry.sets, i, null))}>×</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <button className="quiet" onClick={() => setSets([...entry.sets, { ...entry.sets.at(-1) }])}>+ Same set again</button>
      <More label="Effort, rest, warm-up and notes" filled={has(entry, "effort", "rest", "tags", "notes")}>
        <Labelled label="Effort 1–10"><AmountInput label={`${name}, effort`} value={entry.effort} dimension="effort" dimensions={dimensions} onChange={(v) => onChange(withKey(entry, "effort", v))} /></Labelled>
        <Labelled label="Rest min:s"><AmountInput label={`${name}, rest`} value={entry.rest} dimension="time" dimensions={dimensions} onChange={(v) => onChange(withKey(entry, "rest", v))} /></Labelled>
        <Labelled label="Warm-up"><input type="checkbox" checked={warmup} onChange={(e) => {
          const tags = [...(entry.tags ?? []).filter((t) => t !== "warmup"), ...(e.target.checked ? ["warmup"] : [])];
          onChange(withKey(entry, "tags", tags.length ? tags : undefined));
        }} /></Labelled>
        <Labelled label="Notes" wide><input value={entry.notes ?? ""} onChange={(e) => onChange(withKey(entry, "notes", e.target.value))} /></Labelled>
      </More>
    </section>
  );
}

export function SessionEditor({ session, aliases, onChange, onAliases, ...shared }: Shared & {
  session: Session; aliases: Alias[]; onChange(session: Session): void; onAliases(aliases: Alias[]): void;
}) {
  const { definitions, dimensions } = shared;
  const listId = useId();
  const [adding, setAdding] = useState("");
  const set = (key: string) => (value: unknown) => onChange(withKey(session, key, value));
  const [date, time] = [session.start.slice(0, 10), session.start.slice(11, 16)];
  const setStart = (d: string, t: string) => d && onChange({ ...session, start: startOf(d, t, timeZone) });
  const entries = session.entries ?? [];
  const setEntries = (next: Entry[]) => onChange(withKey(session, "entries", next.length ? next : undefined));
  const sensors = session.sensors ?? [];
  const setSensors = (next: Sensor[]) => onChange(withKey(session, "sensors", next.length ? next : undefined));

  const choices = new Map<string, string>(definitions.packs.flatMap((p) => Object.keys(p.exercises ?? {}).map((id) => [`${title(id)} (${words(p.pack)})`, `${p.pack}/${id}`] as const)));
  const add = (text: string) => {
    const exercise = choices.get(text);
    setAdding(exercise ? "" : text);
    if (exercise) setEntries([...entries, { exercise, sets: [{}] }]);
  };

  return (
    <>
      <div className="fields">
        <Labelled label="Date"><input type="date" required value={date} onChange={(e) => setStart(e.target.value, time)} /></Labelled>
        <Labelled label="Start"><input type="time" value={time} onChange={(e) => setStart(date, e.target.value)} /></Labelled>
        <Labelled label="Sport"><input value={session.sport ?? ""} onChange={(e) => set("sport")(e.target.value)} /></Labelled>
      </div>
      <More label="Place, length, body weight, effort, heart rate and notes" filled={has(session, "place", "duration", "body_mass", "effort", "sensors", "notes")}>
        <Labelled label="Place"><input value={session.place ?? ""} onChange={(e) => set("place")(e.target.value)} /></Labelled>
        <Labelled label="Whole session min:s"><AmountInput label="Whole session" value={session.duration} dimension="time" dimensions={dimensions} onChange={set("duration")} /></Labelled>
        <Labelled label="Body weight kg"><AmountInput label="Body weight" value={session.body_mass} dimension="mass" dimensions={dimensions} onChange={set("body_mass")} /></Labelled>
        <Labelled label="Effort 1–10"><AmountInput label="Session effort" value={session.effort} dimension="effort" dimensions={dimensions} onChange={set("effort")} /></Labelled>
        {sensors.map((s, i) => !s.file && (
          <fieldset className="field" key={i}>
            <legend>{title(s.dimension)}, average and max</legend>
            {(["average", "max"] as const).map((key) => (
              <AmountInput key={key} label={`${title(s.dimension)}, ${key}`} value={s[key]} dimension={s.dimension} dimensions={dimensions} onChange={(v) => {
                const next = withKey(s, key, v);
                setSensors(replaceAt(sensors, i, next.average === undefined && next.max === undefined ? null : next));
              }} />
            ))}
          </fieldset>
        ))}
        {[...new Set(sensors.flatMap((s) => s.file ?? []))].map((file) => (
          <p className="wide" key={file}>
            Watch file: {sensors.filter((s) => s.file === file).map((s) => words(s.dimension)).join(", ")}.{" "}
            <button className="quiet" onClick={() => setSensors(sensors.filter((s) => s.file !== file))}>Remove file</button>
          </p>
        ))}
        {!sensors.some((s) => s.dimension === "heart_rate") && (
          <Labelled label="Average heart rate"><AmountInput label="Average heart rate" value={undefined} dimension="heart_rate" dimensions={dimensions}
            onChange={(average) => average !== undefined && setSensors([...sensors, { dimension: "heart_rate", average }])} /></Labelled>
        )}
        <Labelled label="Notes" wide><input value={session.notes ?? ""} onChange={(e) => set("notes")(e.target.value)} /></Labelled>
      </More>

      {entries.map((entry, i) => <EntryEditor key={i} {...shared} entry={entry} onChange={(next) => setEntries(replaceAt(entries, i, next))} />)}

      <input className="add" list={listId} placeholder="Add an exercise by hand" aria-label="Add an exercise by hand" value={adding} onChange={(e) => add(e.target.value)} />
      <datalist id={listId}>{[...choices.keys()].map((c) => <option key={c} value={c} />)}</datalist>

      {aliases.map((a, i) => (
        <p className="remember" key={a.name}>
          From now on, “{a.name}” means {words(a.exercise)}. <button className="quiet" onClick={() => onAliases(replaceAt(aliases, i, null))}>Do not remember</button>
        </p>
      ))}
    </>
  );
}
