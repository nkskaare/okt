import { useEffect, useRef, useState } from "react";
import { ArrowUp, Check, Keyboard, ListTodo, MapPin, MapPinOff, MessageSquareText, Mic, Minus, Pause, Pencil, Play, Plus, Route, Square, Trash2, Undo2, X, type LucideIcon } from "lucide-react";
import type { Dimensions, Entry, ExerciseEntry, PerformedSet, Session, Value } from "../src/core/types.ts";
import type { Definitions } from "../src/core/definitions.ts";
import { SportIcon } from "./SportIcon.tsx";
import { addAgain, isBlank, lastEnd, sinceLast } from "../src/core/sets.ts";
import { addPlanned } from "../src/core/planned.ts";
import { instantIn } from "../src/core/time.ts";
import { dimensionOf, formatAmount, parseAmount } from "../src/core/units.ts";
import { toGpx } from "../src/core/track.ts";
import { Offline, reachable, timeZone, type Overview } from "./api.ts";
import { AddExercise, replaceAt, ValueInput, withKey } from "./Editor.tsx";
import { activeMs, type LiveSession, type Location } from "./live.ts";
import { Queue } from "./Queue.tsx";
import { isAsking } from "./thread.ts";
import type { Run } from "./Logs.tsx";
import { useKept } from "./kept.ts";
import { Meter, MessageBox } from "./MessageBox.tsx";
import type { Planned } from "./planning.ts";
import { PlanNow, Today } from "./Today.tsx";
import { addFile, FileButton, interpret, type Open } from "./Review.tsx";
import { fieldOf, showValue, title, unitName, words } from "./show.ts";
import { IconButton } from "./IconButton.tsx";
import { sportId, sportName, suggestSports } from "./sports.ts";
import { canListen, useVoice } from "./voice.ts";
import { cx, error, hint, notice, question, quiet, tag } from "./ui.ts";

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  return `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ""}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
};
export function useNow(running: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [running]);
  return now;
}
export const Clock = ({ recording: { live } }: { recording: LiveSession }) => {
  const now = useNow(live !== null && !live.pausedAt);
  return live && <span className={cx("whitespace-nowrap before:mr-1.5", live.pausedAt ? "text-muted before:content-['‖'] sm:before:hidden" : "before:text-error before:content-['●']")}><span className="max-sm:sr-only">{live.pausedAt ? "Paused" : "Recording"} </span>{clock(activeMs(live, now))}</span>;
};

const LOCATIONS: [Location, string, LucideIcon, string][] = [
  ["off", "No location", MapPinOff, "Location off"],
  ["place", "Place", MapPin, "Finds you once, to fill in a place you have named before"],
  ["route", "Route", Route, "Records distance and speed while this page is open"],
];

const WAY = "grid max-w-36 flex-1 justify-items-center gap-1 border-transparent bg-transparent text-sm aria-expanded:bg-panel";

/** Start a session, or log one that is over. */
export function Start({ recording, overview, busy, run, setOpen, logged, planned, onPlanned }: {
  recording: LiveSession; overview: Overview; busy: string; run: Run; setOpen(open: Open): void; logged: string[]; planned: Planned[]; onPlanned(item: Planned): void;
}) {
  const [sport, setSport] = useKept("sport", "");
  const [locations, setLocations] = useKept<Record<string, Location>>("locations", {});
  const [text, setText] = useKept("text", "");
  const [describing, setDescribing] = useState(text !== "");
  const id = sportId(sport);
  const location = locations[id] ?? "off";
  const { matches, meant, isNew } = suggestSports(sport, logged);
  const start = () => {
    setSport(sportName(id));
    recording.start(id, location);
  };
  return (
    <main className="mx-auto flex min-h-[calc(100dvh-var(--header))] max-w-184 flex-col items-center gap-6 px-4 pt-6 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <Today items={planned} dimensions={overview.dimensions} onStart={onPlanned} />
      <form className="w-full" onSubmit={(e) => { e.preventDefault(); if (meant) setSport(sportName(meant)); else (document.activeElement as HTMLElement | null)?.blur(); }}>
        <input className="min-h-14 rounded-none border-0 border-b bg-transparent px-0 pt-0 pb-1 text-center text-[1.75rem] font-medium focus-visible:border-b-2 focus-visible:border-accent focus-visible:outline-none" aria-label="Sport" placeholder="What are we training?" autoComplete="off" autoCapitalize="sentences" spellCheck enterKeyHint="done"
          value={sport} onFocus={(e) => e.target.select()} onChange={(e) => setSport(e.target.value)} />
        <div className="mt-4 flex min-h-24 flex-wrap content-start items-center justify-center gap-2" aria-label="Suggestions" role="group">
          {meant && <button type="button" className="rounded-full border-warning text-warning" onClick={() => setSport(sportName(meant))}>Did you mean {sportName(meant)}?</button>}
          {matches.map((s) => <button type="button" className="flex items-center gap-1.5 rounded-full border-line" key={s} onClick={() => setSport(sportName(s))}><SportIcon sport={s} size={18} />{sportName(s)}</button>)}
          {isNew && <span className={hint}>New sport. Check the spelling, since it is remembered.</span>}
        </div>
      </form>
      <button className="group mt-auto size-24 shrink-0 rounded-full border-4 border-ink p-1.5" aria-label="Start recording" title="Start recording" onClick={start}>
        <span className="block size-full rounded-full bg-error transition-transform group-active:scale-90" />
      </button>
      <fieldset className="text-center"><legend className="sr-only">Location</legend>
        <div className="flex justify-center gap-2">
          {LOCATIONS.map(([value, label, Icon]) => (
            <label key={value} title={label} className="relative grid size-11 place-items-center rounded-full text-muted has-checked:bg-panel has-checked:text-accent has-focus-visible:outline-2 has-focus-visible:outline-accent"><input type="radio" className="absolute inset-0 size-full cursor-pointer opacity-0" name="location" aria-label={label} checked={location === value} onChange={() => setLocations({ ...locations, [id]: value })} /><Icon size={20} aria-hidden="true" /></label>
          ))}
        </div>
        <p className={hint}>{LOCATIONS.find(([value]) => value === location)![3]}</p>
      </fieldset>
      <section className="mt-4 grid w-full grid-cols-1 gap-3 border-t border-line pt-4">
        <h2 className="text-center text-sm font-normal text-muted">Already done?</h2>
        <div className="flex justify-center gap-2">
          {overview.model && <button className={WAY} aria-expanded={describing} onClick={() => setDescribing(!describing)}><MessageSquareText size={20} aria-hidden="true" />Describe</button>}
          <FileButton className={WAY} busy={busy} onFile={(file) => void run("Reading file", async () => setOpen(await addFile(null, file)))} />
          <button className={WAY} disabled={!!busy} onClick={() => setOpen({ session: { id: "draft", start: new Intl.DateTimeFormat("sv-SE").format(new Date()) }, questions: [], aliases: [], problems: [], unsaid: [], said: [] })}><Pencil size={20} aria-hidden="true" />By hand</button>
        </div>
        {describing && overview.model && (
          <MessageBox text={text} setText={setText} busy={busy} run={run} canRecord={overview.transcriber !== null && canListen()} placeholder="Leg extensions, 35 kilos, 10 reps, 2 sets"
            onText={(said) => void run("Reading", async () => { setOpen(await interpret(null, said)); setText(""); })} />
        )}
      </section>
    </main>
  );
}

/** Which value is open for correction. The path goes through supersets. */
interface Selected {
  path: number[];
  set: number;
  field: string;
  original: Value | undefined;
}
const flatten = (entries: Entry[], path: number[] = []): { entry: ExerciseEntry; path: number[] }[] =>
  entries.flatMap((e, i) => ("group" in e ? flatten(e.group, [...path, i]) : [{ entry: e, path: [...path, i] }]));
function changeEntry(entries: Entry[], [i, ...rest]: number[], change: (entry: ExerciseEntry) => ExerciseEntry | null): Entry[] {
  const entry = entries[i!]!;
  if (!("group" in entry)) return replaceAt(entries, i!, change(entry));
  const group = changeEntry(entry.group, rest, change);
  return replaceAt(entries, i!, group.length ? { group } : null);
}

/** The session going on now. */
export function LiveScreen({ recording, overview, definitions, busy, run, setOpen, places }: {
  recording: LiveSession; overview: Overview; definitions: Definitions; busy: string; run: Run; setOpen(open: Open): void; places: string[];
}) {
  const { change, track, send } = recording;
  const live = recording.live!;
  const { session, messages } = live;
  const { dimensions } = overview;
  const speech = overview.transcriber !== null && canListen();
  const now = useNow(!live.pausedAt);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const [voiceError, setVoiceError] = useState("");
  const [routeFailed, setRouteFailed] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  const all = flatten(session.entries ?? []);
  const entry = selected && all.find((e) => e.path.join() === selected.path.join())?.entry;
  const set = selected && entry?.sets[selected.set];
  const about = selected && set ? `${title(entry.exercise)}, set ${selected.set + 1}, ${words(selected.field)}` : undefined;
  const [queue, setQueue] = useState(false);
  const [answering, setAnswering] = useState("");
  const asking = messages.filter(isAsking);
  const waiting = messages.filter((m) => m.status === "waiting").length;
  /** The message whose question is on screen. What is said next may be the answer. */
  const prompt = asking.find((m) => m.id === answering) ?? (waiting ? undefined : asking.findLast((m) => m.question === "open"));
  const say = (what: string | Blob, at?: number) => { send(what, { about, replyTo: about ? undefined : prompt?.id, at }); setSelected(null); setAnswering(""); };
  const voice = useVoice((audio, startedAt) => { setVoiceError(""); say(audio, startedAt); }, setVoiceError);
  const sets = all.reduce((n, e) => n + e.entry.sets.length, 0);
  useEffect(() => void bottom.current?.scrollIntoView({ block: "end" }), [sets]);

  // Undo is about the last message, so it ends when something is corrected by hand.
  const edit = (next: Session) => change(() => ({ session: next, before: null }));
  const setEntries = (entries: Entry[]) => edit(withKey(session, "entries", entries.length ? entries : undefined));
  const setSets = (path: number[], next: (sets: PerformedSet[]) => PerformedSet[]) =>
    setEntries(changeEntry(session.entries!, path, (e) => { const s = next(e.sets); return s.length ? { ...e, sets: s } : null; }));
  const setValue = (value: Value | undefined) => setSets(selected!.path, (s) => replaceAt(s, selected!.set, withKey(s[selected!.set]!, selected!.field, value)));

  const last = messages.at(-1);
  const latest = Math.max(last?.at ?? 0, lastEnd(all.flatMap((e) => e.entry.sets)) ?? 0);
  const failed = messages.find((m) => m.status === "failed");
  const unread = messages.filter((m) => m.status !== "done");
  const passed = asking.filter((m) => m !== prompt);
  const more = [unread.length > 0 && `${unread.length} unread ${unread.length === 1 ? "message" : "messages"}`, passed.length > 0 && `${passed.length} unanswered ${passed.length === 1 ? "question" : "questions"}`].filter(Boolean).join(", ");
  // An emptied list is closed, and does not open again with the next message.
  if (queue && !more) setQueue(false);
  const listing = queue && more !== "" && !selected && !voice.levels;
  const { distance, moving } = track;
  const lost = live.location === "route" ? activeMs(live, now) / 1000 - moving : 0;

  /** What is not read yet comes along as words, to add by hand. */
  const finish = (withRoute: boolean) => run("Finishing", async () => {
    const end = live.pausedAt ?? Date.now();
    let done: Open = {
      session: { ...session, duration: Math.round((end - live.startedAt) / 1000) },
      bodyMass: live.bodyMass, questions: asking.flatMap((m) => m.asked!.map((q) => `“${m.text}”: ${q}`)), aliases: live.aliases, unsaid: live.unsaid, problems: [], said: messages.filter((m) => m.text).map((m) => ({ from: "user", text: m.text })),
    };
    if (unread.length) done.questions = [...done.questions, ...unread.map((m) => (m.text ? `This was not read: “${m.text}” Send it again below, or add it by hand.` : "A voice message was not written down. What did it say?"))];
    if (withRoute && live.location === "route" && track.segments.flat().length > 1) {
      try {
        // Sending to a sleeping computer hangs instead of failing.
        if (!(await reachable())) throw new Offline();
        done = await addFile(done, new File([toGpx(track.segments, session.sport)], "route.gpx"));
      } catch (e) {
        if (e instanceof Offline) return recording.lost();
        setRouteFailed(true);
        change(() => ({ finished: false }));
        throw e;
      }
      if (lost > 60) done.questions = [...done.questions, `The GPS was off for about ${Math.round(lost / 60)} min, so the distance is too short. What was it?`];
    }
    setOpen(done);
    recording.end();
  });
  // Goes on by itself once everything is read and the server is there.
  const ready = live.finished && !unread.length && !recording.offline && !busy;
  useEffect(() => {
    if (ready) void finish(true);
  }, [ready]);
  const finishWithout = () => {
    const sounds = unread.filter((m) => !m.text).length;
    const lose = [sounds > 0 && `${sounds === 1 ? "a voice message" : `${sounds} voice messages`} that nobody has written down`, track.segments.flat().length > 1 && live.location === "route" && "the route"].filter(Boolean).join(" and ");
    if (!lose || confirm(`This throws away ${lose}. Finish anyway?`)) void finish(false);
  };

  return (
    <main className="mx-auto flex min-h-[calc(100dvh-var(--header))] max-w-184 flex-col">
      <div className="grid flex-1 grid-cols-1 content-start gap-5 px-4 pt-3 pb-5">
        <div className="flex items-center gap-1">
          <h1 className="flex min-w-0 flex-1 items-center gap-2 wrap-anywhere"><SportIcon sport={session.sport} size={26} /><span className="min-w-0">{session.sport ? sportName(session.sport) : "Session"}</span></h1>
          {live.pausedAt ? (
            <>
              <IconButton icon={Play} label="Resume" onClick={recording.resume} />
              <IconButton icon={Square} label="Finish session" className="text-error [&_svg]:fill-current" disabled={!!busy || live.finished} onClick={() => change(() => ({ finished: true }))} />
            </>
          ) : <IconButton icon={Pause} label="Pause or finish" onClick={recording.pause} />}
        </div>
        <label className="-mt-5 flex items-center gap-1 text-muted"><MapPin size={18} aria-hidden="true" />
          <input className="min-h-10 border-transparent bg-transparent pl-1 text-ink" list="places" aria-label="Place" placeholder="Add place" value={session.place ?? ""} onChange={(e) => edit(withKey(session, "place", e.target.value))} />
          <datalist id="places">{places.map((p) => <option key={p} value={p} />)}</datalist>
        </label>
        {routeFailed && !busy && <button onClick={() => void finish(false)}>Finish without the route</button>}
        <dl className="grid grid-cols-3 gap-4">
          <div><dt className="text-xs text-muted">{live.pausedAt && !live.finished ? "Paused" : "Time"}</dt><dd className="text-[1.75rem] leading-9 font-medium">{clock(activeMs(live, now))}</dd></div>
          {live.location === "route" ? (
            <>
              <div><dt className="text-xs text-muted">Distance, km</dt><dd className="text-[1.75rem] leading-9 font-medium">{track.last ? (distance / 1000).toFixed(2) : "–"}</dd></div>
              <div><dt className="text-xs text-muted">Average, min/km</dt><dd className="text-[1.75rem] leading-9 font-medium">{distance > 50 ? clock((moving / distance) * 1000 * 1000) : "–"}</dd></div>
            </>
          ) : (
            <>
              <div><dt className="text-xs text-muted">Since last</dt><dd className="text-[1.75rem] leading-9 font-medium">{latest ? clock(now - latest) : "–"}</dd></div>
              <div><dt className="text-xs text-muted">Sets</dt><dd className="text-[1.75rem] leading-9 font-medium">{sets}</dd></div>
            </>
          )}
        </dl>
        {live.location === "route" && !track.last && !track.error && <p className={hint}>Waiting for the GPS.</p>}
        {track.error && <p className={error} role="alert">{track.error}</p>}

        {live.planned && <PlanNow planned={live.planned} session={session} definitions={definitions} dimensions={dimensions} onDone={(index) => {
          const added = addPlanned(session, live.planned!, index, instantIn(new Date(), timeZone));
          edit(added.session);
          // The plan gives a range, so ask what it was.
          setSelected(added.open[0] ? { path: added.path, set: added.set, field: added.open[0], original: undefined } : null);
        }} />}

        {all.map(({ entry: e, path }) => {
          const fields = definitions.exercise(e.exercise)?.fields ?? {};
          const used = Object.keys(fields).filter((f) => e.sets.some((s) => f in s));
          const shown = [...(used.length ? used : Object.keys(fields).slice(0, 2)), ...["side", "rest"].filter((f) => e.sets.some((s) => f in s))];
          const name = title(e.exercise);
          return (
            <div key={path.join()}><table className="w-full">
              <thead><tr><th scope="col" className="py-1 pr-2.5 text-left align-bottom font-semibold">{name}{path.length > 1 && <small> superset</small>}{e.tags?.map((t) => <span key={t} className={cx(tag, "ml-2 font-normal")}>{t}</span>)}</th>{shown.map((f) => <th scope="col" className="py-1 pr-2.5 text-right align-bottom text-xs font-normal text-muted" key={f}>{words(f)} <small>{unitName(fieldOf(definitions.exercise(e.exercise), f), dimensions)}</small></th>)}</tr></thead>
              <tbody>{e.sets.map((s, i) => {
                const since = sinceLast(e.sets, i);
                return (
                <tr key={i} className="border-t border-line">
                  <th scope="row" className="text-left font-normal whitespace-nowrap text-muted">{i + 1}{since !== undefined && <small className="ml-2" title="Since the set before was finished">+{clock(since * 1000)}</small>}</th>
                  {shown.map((f) => {
                    const on = selected?.path.join() === path.join() && selected.set === i && selected.field === f;
                    const missing = isBlank(s) && f === shown[0];
                    const value = s[f] === undefined ? (missing ? "?" : "–") : showValue(s[f], fieldOf(definitions.exercise(e.exercise), f), dimensions);
                    return (
                      <td key={f} className="text-right"><button className={cx("min-w-16 border-transparent bg-transparent px-2.5 text-right text-lg aria-pressed:border-accent aria-pressed:bg-panel", missing && question)} aria-pressed={on} aria-label={`${name}, set ${i + 1}, ${words(f)}: ${s[f] === undefined ? "unknown" : value}`}
                        onClick={() => setSelected(on ? null : { path, set: i, field: f, original: s[f] })}>{value}</button></td>
                    );
                  })}
                </tr>
                );
              })}</tbody>
            </table>
              {!isBlank(e.sets.at(-1)) && (
                <button className={cx(quiet, "flex items-center gap-1.5 pl-0")} aria-label={`Add ${name}, set ${e.sets.length} again`} onClick={() => setSets(path, (s) => addAgain(s, instantIn(new Date(), timeZone)))}>
                  <Plus size={18} aria-hidden="true" />Add again
                </button>
              )}
            </div>
          );
        })}
        {!all.length && !live.planned?.entries && <p className="py-8 text-muted">{live.location === "route" ? "Say anything worth noting, such as intervals or how it feels." : "Say each set when it is done, or everything at once."}</p>}
        <AddExercise className="border-transparent bg-transparent pl-0" definitions={definitions} sport={session.sport} onAdd={(exercise) => setEntries([...(session.entries ?? []), { exercise, sets: [{}] }])} />
        <div ref={bottom} />
      </div>

      <section className="sticky bottom-0 grid grid-cols-1 gap-3 border-t border-line bg-panel px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]" aria-label="Message">
        {selected && set && entry && (
          <Correct name={about!} heard={entry.heard} value={set[selected.field]} field={selected.field} definitions={definitions} exercise={entry.exercise} dimensions={dimensions}
            onChange={setValue} onUndo={() => setValue(selected.original)} onClose={() => setSelected(null)}
            onDelete={() => { setSets(selected.path, (s) => replaceAt(s, selected.set, null)); setSelected(null); }} />
        )}
        {listing && <Queue recording={recording} unread={unread} asking={passed} onAnswer={(id) => { setAnswering(id); setQueue(false); }} onClose={() => setQueue(false)} />}
        {!selected && !voice.levels && !listing && (
          <div aria-live="polite" className="empty:hidden">
            {last && !answering && <p className="text-xl leading-[1.6rem] font-medium wrap-anywhere">{last.text ? `“${last.text}”` : recording.offline ? "Voice message" : last.status === "failed" ? "" : "Writing it down…"}</p>}
            {live.finished && <p className="font-semibold">The session is finished.</p>}
            {recording.offline && (
              <div className="flex items-center justify-between gap-4">
                <p className={hint} role="status">No contact with the server. {live.finished ? "Everything is kept on this phone, and goes on by itself when the server is back." : waiting ? `${waiting === 1 ? "Your message is" : `${waiting} messages are`} kept, and sent when it is back. Just carry on.` : "Just carry on."}</p>
                <button className="shrink-0" onClick={recording.look}>Try now</button>
              </div>
            )}
            {live.finished && (recording.offline || failed) && <button className={cx(quiet, "px-0")} disabled={!!busy} onClick={finishWithout}>Finish without waiting</button>}
            {waiting > 0 && !failed && !recording.offline && <p className={hint}>{waiting > 1 ? `Reading ${waiting} messages…` : "Reading…"}</p>}
            {failed && (
              <div className="flex flex-wrap gap-2"><p className={cx(error, "basis-full")} role="alert">{failed !== last && failed.text ? `“${failed.text}”: ` : ""}{failed.error}</p>
                <button onClick={() => recording.retry(failed.id)}>Try again</button><button onClick={() => recording.drop(failed.id)}>Drop message</button></div>
            )}
            {prompt && (
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">{prompt !== last && <p className={cx(hint, "wrap-anywhere")}>“{prompt.text}”</p>}{prompt.asked!.map((q) => <p className={cx(question, "text-lg")} key={q}>{q}</p>)}</div>
                <button className={cx(quiet, "shrink-0")} onClick={() => { recording.settle(prompt.id); setAnswering(""); }}>Skip</button>
              </div>
            )}
            {!waiting && live.unsaid.length > 0 && <p className={notice}>Not in your words, so check: {live.unsaid.join(", ")}</p>}
            {more && (!waiting || recording.offline || waiting > 1 || failed) && <button className={cx(quiet, "flex items-center gap-1 pl-0")} onClick={() => setQueue(true)}><ListTodo size={18} aria-hidden="true" />{more}</button>}
          </div>
        )}
        {voiceError && <p className={error} role="alert">{voiceError}</p>}

        {overview.model && !live.finished && !listing && (voice.levels ? (
          <>
            <Meter levels={voice.levels} />
            <div className="grid min-h-20 grid-cols-[1fr_auto_1fr] place-items-center">
              <IconButton icon={X} label="Cancel" onClick={voice.cancel} />
              <IconButton icon={ArrowUp} size={32} label="Send" look="primary" shape="large" onClick={voice.send} />
            </div>
          </>
        ) : typing || !speech ? (
          <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { say(text.trim()); setText(""); setTyping(false); } }}>
            {speech && <IconButton icon={Mic} label="Speak instead" onClick={() => setTyping(false)} />}
            <input className="min-w-0" aria-label="Message" autoFocus={typing} enterKeyHint="send" placeholder={prompt ? "Answer here" : "Squats, 5 at 80 kilos"} value={text} onChange={(e) => setText(e.target.value)} />
            <IconButton icon={ArrowUp} label="Send" type="submit" look="primary" disabled={!text.trim()} />
          </form>
        ) : (
          <div className="grid min-h-20 grid-cols-[1fr_auto_1fr] place-items-center">
            <IconButton icon={Keyboard} label="Type" onClick={() => setTyping(true)} />
            <IconButton icon={Mic} size={32} label={selected ? "Say the right value" : prompt ? "Answer" : "Speak"} look="primary" shape="large" onClick={() => void voice.start()} />
            {!selected && live.before && last?.status === "done" && <IconButton icon={Undo2} label="Undo message" onClick={recording.undo} />}
          </div>
        ))}
      </section>
    </main>
  );
}

const STEPS: Record<string, number> = { mass: 2.5, time: 5, distance: 100, length: 0.05 };

/** One value, large enough to hit between sets. */
function Correct({ name, heard, value, field, exercise, definitions, dimensions, onChange, onUndo, onClose, onDelete }: {
  name: string; heard?: string; value: Value | undefined; field: string; exercise: string; definitions: Definitions; dimensions: Dimensions;
  onChange(value: Value | undefined): void; onUndo(): void; onClose(): void; onDelete(): void;
}) {
  const spec = fieldOf(definitions.exercise(exercise), field)!;
  const dimension = dimensionOf(spec);
  const numeric = dimension !== "label" && dimension !== "level";
  const showAs = typeof spec === "object" && "show_as" in spec ? spec.show_as : undefined;
  const step = (direction: number) => {
    const next = Number(((typeof value === "number" ? value : 0) + direction * (STEPS[dimension] ?? parseAmount("1", dimension, showAs ?? "", dimensions))).toPrecision(12));
    onChange(dimensions[dimension]?.signed ? next : Math.max(0, next));
  };
  const input = <ValueInput spec={spec} value={value} label={name} definitions={definitions} dimensions={dimensions} onChange={onChange} />;
  const unit = numeric && typeof value === "number" ? formatAmount(value, dimension, showAs, dimensions).unit : "";
  return (
    <div className="grid gap-3">
      <div className="flex items-start">
        <div className="min-w-0 flex-1"><h2>{name}</h2>{heard && <p className={hint}>Heard “{heard}”</p>}</div>
        <IconButton icon={Trash2} label="Delete set" onClick={onDelete} />
        <IconButton icon={Undo2} label="Undo change" onClick={onUndo} />
        <IconButton icon={Check} label="Done" onClick={onClose} />
      </div>
      {numeric ? <div className="flex items-center justify-between gap-4"><IconButton look="outlined" shape="round" icon={Minus} label="Less" onClick={() => step(-1)} /><span className="flex items-baseline gap-1.5 [&_input]:w-28 [&_input]:border-transparent [&_input]:bg-transparent [&_input]:text-center [&_input]:text-4xl [&_input]:font-medium">{input}{unit && <small>{unit}</small>}</span><IconButton look="outlined" shape="round" icon={Plus} label="More" onClick={() => step(1)} /></div> : input}
    </div>
  );
}
