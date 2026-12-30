import { type CSSProperties, useRef } from "react";
import { api } from "./api.ts";
import type { Run } from "./Logs.tsx";
import { useVoice, VOICE_BARS } from "./voice.ts";

/** Loudness while a voice message is recorded. */
export const Meter = ({ levels }: { levels: number[] }) => (
  <div className="meter" role="img" aria-label="Microphone level">
    {Array.from({ length: VOICE_BARS }, (_, i) => <span key={i} style={{ "--level": levels[levels.length - VOICE_BARS + i] ?? 0 } as CSSProperties} />)}
  </div>
);

/** A message about a session that is over. A voice message is written down first, so it can be corrected. */
export function MessageBox({ text, setText, onText, busy, run, canRecord, placeholder }: {
  text: string; setText(text: string): void; onText(text: string): void; busy: string; run: Run; canRecord: boolean; placeholder: string;
}) {
  const latest = useRef(text);
  latest.current = text;
  const voice = useVoice(
    (audio) => void run("Listening", async () => setText([latest.current.trim(), (await api.transcribe(audio)).text.trim()].filter(Boolean).join(" "))),
    (message) => void run("", async () => { throw new Error(message); }),
  );
  const submit = () => text.trim() && !busy && !voice.levels && onText(text);
  return (
    <form className="message-box" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      {voice.levels ? <Meter levels={voice.levels} /> : (
        <textarea aria-label="Message" rows={2} value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && submit()} />
      )}
      <div className="actions">
        {canRecord && (voice.levels
          ? <><button type="button" className="primary" onClick={voice.send}>Done speaking</button><button type="button" onClick={voice.cancel}>Cancel</button></>
          : <button type="button" className={text.trim() ? "" : "primary"} disabled={!!busy} onClick={() => void voice.start()}>{busy === "Listening" ? "Writing it down…" : "Speak"}</button>)}
        {!voice.levels && <button className={text.trim() || !canRecord ? "primary" : ""} disabled={!text.trim() || !!busy}>{busy === "Reading" ? "Reading…" : "Send"}</button>}
      </div>
    </form>
  );
}
