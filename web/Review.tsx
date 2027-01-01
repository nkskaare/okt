import { useRef, useState } from "react";
import { Watch } from "lucide-react";
import type { Logged } from "../src/core/plans.ts";
import type { StoredSession } from "../src/core/types.ts";
import type { Definitions } from "../src/core/definitions.ts";
import type { Draft, Line } from "../src/core/interpret.ts";
import { api, Offline, reachable, type Overview } from "./api.ts";
import { SessionEditor, withKey } from "./Editor.tsx";
import type { Run } from "./Logs.tsx";
import { MessageBox } from "./MessageBox.tsx";
import { plannedFor } from "./planning.ts";
import { title } from "./show.ts";
import { canListen } from "./voice.ts";
import { cx, error, notice, page, primary, question, quiet } from "./ui.ts";

export interface Open extends Draft {
  said: Line[];
  /** Set when correcting a stored session. */
  stored?: StoredSession;
}

/** Say something about a session that is over: a new one, or one that is open. */
export async function interpret(open: Open | null, text: string): Promise<Open> {
  const said: Line[] = [...(open?.said ?? []), ...(open?.questions ?? []).map((q) => ({ from: "app" as const, text: q })), { from: "user" as const, text }];
  const draft = await api.interpret(said, open?.session, open?.stored?.logId);
  // What was not answered is still open.
  const questions = draft.unanswered ? [...(open?.questions ?? []), ...draft.questions] : draft.questions;
  return { ...draft, questions, bodyMass: draft.bodyMass ?? open?.bodyMass, aliases: [...(open?.aliases ?? []).filter((a) => !draft.aliases.some((b) => b.name === a.name)), ...draft.aliases], said, stored: open?.stored };
}
export async function addFile(open: Open | null, file: File): Promise<Open> {
  const draft = await api.addRecording(file, open?.session, open?.stored?.logId);
  return open ? { ...open, session: draft.session, problems: draft.problems, questions: [...open.questions, ...draft.questions] } : { ...draft, said: [] };
}

/** Check and correct everything before it is saved. */
export function Review({ open, setOpen, overview, definitions, busy, run, onSaved, knownTags, done }: {
  /** Sessions that were planned. */
  done: Logged[];
  knownTags: string[];
  open: Open; setOpen(open: Open | null): void; overview: Overview; definitions: Definitions; busy: string; run: Run; onSaved(): Promise<void>;
}) {
  const [text, setText] = useState("");
  const say = (what: string) => run("Reading", async () => {
    setOpen(await interpret(open, what));
    setText("");
  });
  const save = () => run("Saving", async () => {
    const { session, aliases, bodyMass, stored } = open;
    try {
      // Sending to a sleeping computer hangs instead of failing.
      if (!(await reachable())) throw new Offline();
      if (stored) await api.replace(stored.id, stored.revision, session, aliases, bodyMass);
      else await api.add(session, aliases, bodyMass);
    } catch (e) {
      if (e instanceof Offline) throw new Error(`No contact with the server, so this is not saved yet. It is kept on this phone, so save again when the server is back.`);
      throw e;
    }
    setOpen(null);
    await onSaved();
  });
  const { bodyMass: weighed } = overview;
  const { start } = open.session;
  const lastBodyMass = weighed && (start.length > 10 ? Date.parse(weighed.at) <= Date.parse(start) : weighed.at.slice(0, 10) <= start) ? weighed.value : undefined;
  /** What the plan has on that day, in case this was it. */
  const planned = open.session.planned ? [] : plannedFor(overview.plans, done, start.slice(0, 10)).filter((p) => !p.done);
  const setPlanned = (id: string | undefined) => setOpen({ ...open, session: withKey(open.session, "planned", id) });
  const asking = open.questions.length > 0;
  const box = overview.model && (
    <MessageBox text={text} setText={setText} onText={say} busy={busy} run={run} canRecord={overview.transcriber !== null && canListen()}
      placeholder={asking ? "Answer here" : "Say what to change or add"} />
  );
  return (
    <main className={cx(page, "grid max-w-184 grid-cols-1 gap-5")}>
      <h1>{open.stored ? "Correct session" : "Check before saving"}</h1>
      {asking && <div className="grid gap-3 bg-panel p-4">{open.questions.map((q) => <p className={question} key={q}>{q}</p>)}{box}</div>}
      {open.problems.length > 0 && <ul className={cx(error, "list-disc pl-5")}>{open.problems.map((p, i) => <li key={i}>{p.where ? `${p.where}: ` : ""}{p.message}</li>)}</ul>}
      {open.unsaid.length > 0 && <div className={notice}>These numbers are not in your words. Check them:<ul className="list-disc pl-5">{open.unsaid.map((u) => <li key={u}>{u}</li>)}</ul></div>}
      <SessionEditor key={open.said.length} session={open.session} aliases={open.aliases} definitions={definitions} dimensions={overview.dimensions} knownTags={knownTags}
        onChange={(session) => setOpen({ ...open, session, problems: [] })} onAliases={(aliases) => setOpen({ ...open, aliases })}
        bodyMass={open.bodyMass} lastBodyMass={lastBodyMass} onBodyMass={(bodyMass) => setOpen({ ...open, bodyMass })} />
      {planned.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="From the plan"><span className="text-sm text-muted">Was this from the plan?</span>
          {planned.map(({ plan, session }) => <button key={`${plan.plan}/${session.id}`} className="rounded-full border-line" onClick={() => setPlanned(`${plan.plan}/${session.id}`)}>{title(session.id)}</button>)}</div>
      )}
      {open.session.planned && <p className="text-sm">From the plan: {title(open.session.planned)} <button className={quiet} onClick={() => setPlanned(undefined)}>It was not</button></p>}
      {!asking && box}
      {open.said.length > 0 && (
        <details>
          <summary>What you said</summary>
          <blockquote className="mt-2 border-l-2 border-line pl-3 text-muted">{open.said.filter((l) => l.from === "user").map((l, i) => <p key={i}>{l.text}</p>)}</blockquote>
        </details>
      )}
      <div className="flex flex-wrap gap-2">
        <button className={asking ? undefined : primary} disabled={!!busy} onClick={save}>{busy === "Saving" ? "Saving…" : asking ? "Save without answering" : "Save"}</button>
        <FileButton busy={busy} onFile={(file) => run("Reading file", async () => setOpen(await addFile(open, file)))} />
        <button disabled={!!busy} onClick={() => confirm(open.stored ? "Drop your changes?" : "Throw away this session?") && setOpen(null)}>{open.stored ? "Cancel" : "Discard"}</button>
      </div>
    </main>
  );
}

export function FileButton({ busy, onFile, className = "flex items-center gap-2" }: { busy: string; onFile(file: File): void; className?: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className={className} disabled={!!busy} onClick={() => input.current!.click()}><Watch size={20} aria-hidden="true" />{busy === "Reading file" ? "Reading…" : "Watch file"}</button>
      <input ref={input} type="file" hidden aria-label="Watch file" onChange={(e) => {
        const file = e.target.files?.[0];
        // Otherwise choosing the same file again does nothing.
        e.target.value = "";
        if (file) onFile(file);
      }} />
    </>
  );
}
