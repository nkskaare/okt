import { useRef } from "react";
import { ArrowUp, LoaderCircle, Mic, X } from "lucide-react";
import { api } from "./api.ts";
import { IconButton } from "./IconButton.tsx";
import type { Run } from "./Logs.tsx";
import { useVoice, VOICE_BARS } from "./voice.ts";

/** Loudness while a voice message is recorded. */
export const Meter = ({ levels }: { levels: number[] }) => (
  <div className="flex h-12 min-w-0 flex-1 items-center gap-0.5" role="img" aria-label="Microphone level">
    {Array.from({ length: VOICE_BARS }, (_, i) => <span key={i} className="flex-1 bg-accent" style={{ height: `max(3px, ${(levels[levels.length - VOICE_BARS + i] ?? 0) * 100}%)` }} />)}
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
    <form className="flex items-end gap-1" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      {voice.levels ? <Meter levels={voice.levels} /> : (
        <textarea className="min-w-0 flex-1" aria-label="Message" rows={2} value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && submit()} />
      )}
      {voice.levels ? (
        <>
          <IconButton icon={X} label="Cancel" onClick={voice.cancel} />
          <IconButton icon={ArrowUp} label="Done speaking" look="primary" onClick={voice.send} />
        </>
      ) : (
        <>
          {canRecord && <IconButton icon={busy === "Listening" ? LoaderCircle : Mic} label={busy === "Listening" ? "Writing it down" : "Speak"} disabled={!!busy} look={text.trim() ? "plain" : "primary"} spin={busy === "Listening"} onClick={() => void voice.start()} />}
          {(text.trim() || !canRecord) && <IconButton icon={busy === "Reading" ? LoaderCircle : ArrowUp} label={busy === "Reading" ? "Reading" : "Send"} type="submit" look="primary" spin={busy === "Reading"} disabled={!text.trim() || !!busy} />}
        </>
      )}
    </form>
  );
}
