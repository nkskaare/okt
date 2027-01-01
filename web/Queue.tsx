import { useEffect, useState } from "react";
import { Check, Pencil, Trash2, X } from "lucide-react";
import { IconButton } from "./IconButton.tsx";
import type { LiveSession, Message } from "./live.ts";
import { cx, error, hint, question, quiet } from "./ui.ts";

const timeOf = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

/** What is not read yet, to edit or drop, and questions that were passed by, to answer or skip. */
export function Queue({ recording, unread, asking, onAnswer, onClose }: {
  recording: LiveSession; unread: Message[]; asking: Message[]; onAnswer(id: string): void; onClose(): void;
}) {
  const [editing, setEditing] = useState("");
  return (
    <div className="grid max-h-[55dvh] grid-cols-1 gap-3 overflow-y-auto" role="region" aria-label="Messages">
      <div className="flex items-center justify-between"><h2>Messages</h2><IconButton icon={X} label="Close messages" onClick={onClose} /></div>
      {unread.map((m) => (editing === m.id ? <Rewrite key={m.id} message={m} recording={recording} onDone={() => setEditing("")} /> : (
        <div key={m.id} className="flex items-start gap-1 border-t border-line pt-2">
          <div className="min-w-0 flex-1">
            <p className="wrap-anywhere">{m.text ? `“${m.text}”` : "Voice message"}</p>
            <p className={m.status === "failed" ? cx(error, "text-sm") : hint}>{timeOf(m.at)}, {m.status === "failed" ? m.error : "not read yet"}</p>
          </div>
          <IconButton icon={Pencil} size={18} label={`Edit ${m.text || "voice message"}`} onClick={() => setEditing(m.id)} />
          <IconButton icon={Trash2} size={18} label={`Drop ${m.text || "voice message"}`} onClick={() => confirm("Drop this message? It cannot be brought back.") && recording.drop(m.id)} />
        </div>
      )))}
      {asking.map((m) => (
        <div key={m.id} className="border-t border-line pt-2">
          <p className={cx(hint, "wrap-anywhere")}>“{m.text}”</p>
          {m.asked!.map((q) => <p key={q} className={question}>{q}</p>)}
          <div className="mt-1 flex gap-2">{!recording.live!.finished && <button onClick={() => onAnswer(m.id)}>Answer</button>}<button className={quiet} onClick={() => recording.settle(m.id)}>Skip</button></div>
        </div>
      ))}
    </div>
  );
}

/** A voice message that is not written down can be listened to, and written by hand. */
function Rewrite({ message, recording, onDone }: { message: Message; recording: LiveSession; onDone(): void }) {
  const [text, setText] = useState(message.text);
  const [sound, setSound] = useState("");
  const { id } = message;
  const { soundOf } = recording;
  const voice = !message.text;
  useEffect(() => {
    if (!voice) return;
    let url = "";
    let open = true;
    void soundOf(id).then((blob) => { if (blob && open) setSound(url = URL.createObjectURL(blob)); });
    return () => { open = false; URL.revokeObjectURL(url); };
  }, [id, voice, soundOf]);
  return (
    <form className="grid gap-2 border-t border-line pt-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) recording.rewrite(id, text.trim()); onDone(); }}>
      {sound && <audio controls src={sound} className="w-full" />}
      <div className="flex items-end gap-1">
        <textarea className="min-w-0 flex-1" aria-label="Edit message" rows={2} autoFocus value={text} placeholder={voice ? "Write what you said" : ""} onChange={(e) => setText(e.target.value)} />
        <IconButton icon={X} label="Cancel editing" onClick={onDone} />
        <IconButton icon={Check} label="Keep changes" type="submit" look="primary" disabled={!text.trim()} />
      </div>
    </form>
  );
}
