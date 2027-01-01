import { useCallback, useEffect, useRef, useState } from "react";
import type { Alias, PlanSession, Session } from "../src/core/types.ts";
import { stampEnd } from "../src/core/sets.ts";
import { instantIn } from "../src/core/time.ts";
import { measure, metresBetween, type Point } from "../src/core/track.ts";
import { api, Offline, reachable, timeZone, whileReachable } from "./api.ts";
import { useLookForServer } from "./contact.ts";
import { useKept } from "./kept.ts";
import { threadBefore } from "./thread.ts";
import { dropSound, dropSounds, keepSound, keptSound } from "./sounds.ts";

/** A voice or text message sent into the session. */
export interface Message {
  id: string;
  /** When the person began to say it, which is as close as we get to when the set ended. */
  at: number;
  /** Empty until a voice message is written down. */
  text: string;
  /** What was selected on screen, so "no, five" can be understood. */
  about?: string;
  status: "waiting" | "failed" | "done";
  error?: string;
  /** The message whose question was on screen when this was sent, so it may be the answer. */
  replyTo?: string;
  /** What it made the AI ask. */
  asked?: string[];
  /** An open question is shown. Once something else is said it waits for "later". */
  question?: "open" | "later" | "settled";
}
export type Location = "off" | "place" | "route";

/** A session being recorded. The clock runs until it is finished, whatever is said. */
export interface Live {
  startedAt: number;
  pausedAt: number | null;
  /** Over, but not everything said is read yet. */
  finished?: boolean;
  /** Milliseconds paused so far, without a pause going on now. */
  paused: number;
  location: Location;
  session: Session;
  /** What the plan said when it was started. */
  planned?: PlanSession;
  bodyMass?: number;
  aliases: Alias[];
  unsaid: string[];
  messages: Message[];
  /** How it was before the last message. */
  before: Pick<Live, "session" | "bodyMass" | "messages"> | null;
}
interface KnownPlace {
  name: string;
  lat: number;
  lon: number;
}

export const activeMs = (live: Live, now: number) => (live.pausedAt ?? now) - live.startedAt - live.paused;

/** A longer silence from the GPS than this is a hole in the route. */
const HOLE = 30_000;
const SAME_PLACE = 200;

export function useLive() {
  const [live, update, latest] = useKept<Live | null>("live", null);
  const [places, setPlaces] = useKept<KnownPlace[]>("places", []);
  const audio = useRef(new Map<string, Blob>());
  const working = useRef(false);
  const [turn, setTurn] = useState(0);
  const [offline, setOffline] = useState(false);
  const change = useCallback((patch: (now: Live) => Partial<Live>) => update((now) => now && { ...now, ...patch(now) }), [update]);
  const changeMessage = useCallback((id: string, patch: Partial<Message>) =>
    change((now) => ({ messages: now.messages.map((m) => (m.id === id ? { ...m, ...patch } : m)) })), [change]);

  const track = useTrack(live, useCallback((point: Point) => {
    const known = places.find((p) => metresBetween(p, point) < SAME_PLACE);
    change((now) => (known && !now.session.place ? { session: { ...now.session, place: known.name } } : {}));
  }, [places, change]));

  useLookForServer(offline && live !== null, () => setOffline(false));

  /** One message at a time, in the order they were said. */
  useEffect(() => {
    const message = live?.messages.find((m) => m.status !== "done");
    if (!live || offline || message?.status !== "waiting" || working.current) return;
    working.current = true;
    /** As it is now: it may be edited or dropped while it is read. */
    const current = () => (stillOn() ? latest.current!.messages.find((m) => m.id === message.id) : undefined);
    const stillOn = () => latest.current?.startedAt === live.startedAt;
    let { text } = message;
    void (async () => {
      if (!(await reachable())) throw new Offline();
      if (!text) {
        const said = audio.current.get(message.id) ?? await keptSound(message.id).catch(() => null);
        if (!said) throw new Error("The sound was lost when the page closed. Say it again.");
        text = (await whileReachable(api.transcribe(said))).text.trim();
        const now = current();
        if (!now) return;
        if (now.text) text = now.text;
        else if (!text) throw new Error("Nothing was heard. Say it again.");
        else changeMessage(message.id, { text });
        audio.current.delete(message.id);
        void dropSound(message.id).catch(() => {});
      }
      // Reading takes a while. If a number was corrected by hand meanwhile, read it again with that in place.
      for (;;) {
        const now = current();
        if (!now) return;
        text = now.text;
        const { session, bodyMass, messages } = latest.current!;
        const draft = await whileReachable(api.interpret([
          ...threadBefore(now, messages), ...(message.about ? [{ from: "app" as const, text: `This is selected on screen: ${message.about}` }] : []), { from: "user", text },
        ], session));
        if (!current()) return;
        if (latest.current!.session !== session || current()!.text !== text) continue;
        if (draft.problems.length) throw new Error(draft.problems.map((p) => p.message).join(" "));
        change((now) => ({
          // An answer settles the question it was for. Other questions wait until the person wants them.
          messages: now.messages.map((m): Message => (
            m.id === message.id ? { ...m, status: "done", ...(draft.questions.length && { asked: draft.questions, question: "open" }) }
              : m.id === message.replyTo && !draft.unanswered ? { ...m, question: "settled" }
                : m.question === "open" ? { ...m, question: "later" } : m)),
          session: stampEnd(session, draft.session, instantIn(new Date(message.at), timeZone)), bodyMass: draft.bodyMass ?? bodyMass,
          before: { session, bodyMass, messages: now.messages.filter((m) => m.id !== message.id) }, unsaid: draft.unsaid,
          aliases: [...now.aliases.filter((a) => !draft.aliases.some((b) => b.name === a.name)), ...draft.aliases],
        }));
        return;
      }
    })().catch((e: Error) => {
      // Without contact the message just waits. It is sent when the server is back.
      if (e instanceof Offline) setOffline(true);
      // If it was written again meanwhile, that is read instead.
      else if (current()?.text === text) changeMessage(message.id, { status: "failed", error: e.message });
    })
      .finally(() => {
        working.current = false;
        setTurn((n) => n + 1);
      });
  }, [live, turn, offline, latest, change, changeMessage]);

  const send = useCallback((what: string | Blob, { about, replyTo, at = Date.now() }: { about?: string; replyTo?: string; at?: number } = {}) => {
    const id = crypto.randomUUID?.() ?? String(Date.now() + Math.random());
    if (typeof what !== "string") {
      audio.current.set(id, what);
      // Without room for it, the sound is still in memory while the page is open.
      void keepSound(id, what).catch(() => {});
    }
    change((now) => ({ messages: [...now.messages, { id, at, text: typeof what === "string" ? what : "", about, replyTo, status: "waiting" }] }));
  }, [change]);

  const soundOf = useCallback(async (id: string) => audio.current.get(id) ?? await keptSound(id).catch(() => null), []);

  return {
    live, change, track, send, offline,
    /** Look for the server now. */
    look: () => void reachable().then((yes) => setOffline(!yes)),
    lost: () => setOffline(true),
    start: (sport: string, location: Location, from?: { plan: string; session: PlanSession }) => {
      const now = Date.now();
      track.clear();
      update({
        startedAt: now, pausedAt: null, paused: 0, location, aliases: [], unsaid: [], messages: [], before: null,
        session: { id: "draft", start: instantIn(new Date(now), timeZone), ...(from && { planned: `${from.plan}/${from.session.id}` }), ...(sport && { sport }), ...(from?.session.place && { place: from.session.place }) },
        ...(from && { planned: from.session }),
      });
    },
    pause: () => change((now) => (now.pausedAt ? {} : { pausedAt: Date.now() })),
    resume: () => change((now) => (now.pausedAt ? { pausedAt: null, finished: false, paused: now.paused + Date.now() - now.pausedAt } : {})),
    retry: (id: string) => changeMessage(id, { status: "waiting", error: undefined }),
    /** Write an unread message again. It keeps its time and place in the line. */
    rewrite: (id: string, text: string) => {
      change((now) => ({ messages: now.messages.map((m) => (m.id === id && m.status !== "done" ? { ...m, text, status: "waiting", error: undefined } : m)) }));
      audio.current.delete(id);
      void dropSound(id).catch(() => {});
    },
    soundOf,
    /** No answer is wanted any more. */
    settle: (id: string) => changeMessage(id, { question: "settled" }),
    drop: (id: string) => {
      change((now) => ({ messages: now.messages.filter((m) => m.id !== id) }));
      void dropSound(id).catch(() => {});
    },
    undo: () => change((now) => (now.before ? { session: now.before.session, bodyMass: now.before.bodyMass, before: null, unsaid: [], messages: now.before.messages } : {})),
    /** Remember where a place is, so it is filled in next time. */
    end: () => {
      const { place } = latest.current?.session ?? {};
      const at = track.first();
      if (place && at) setPlaces((now) => [...now.filter((p) => p.name !== place && metresBetween(p, at) >= SAME_PLACE), { name: place, lat: at.lat, lon: at.lon }]);
      update(null);
      track.clear();
      audio.current.clear();
      void dropSounds().catch(() => {});
    },
  };
}
export type LiveSession = ReturnType<typeof useLive>;

const TRACK = "track";

/** Follows the phone while a session with a route is running, or finds it once for the place. */
function useTrack(live: Live | null, onFirst: (point: Point) => void) {
  const segments = useRef<Point[][]>(null as unknown as Point[][]);
  if (!segments.current) {
    try {
      segments.current = JSON.parse(localStorage.getItem(TRACK) ?? "") as Point[][];
    } catch {
      segments.current = [];
    }
  }
  const [, redraw] = useState(0);
  const [error, setError] = useState("");
  const location = live?.location ?? "off";
  const wanted = live !== null && location !== "off" && !(location === "place" && segments.current.length) && !live.pausedAt;
  const startedAt = live?.startedAt;

  useEffect(() => {
    if (!wanted) return;
    if (!navigator.geolocation) return setError("The browser only allows location over HTTPS or on localhost.");
    setError("");
    let fresh = true;
    let kept = Date.now();
    const keep = () => {
      kept = Date.now();
      try {
        localStorage.setItem(TRACK, JSON.stringify(segments.current));
      } catch {
        setError("This phone has no room to keep the route if the page closes. Finish and save soon.");
      }
    };
    const watch = navigator.geolocation.watchPosition(({ coords, timestamp }) => {
      if (coords.accuracy > (location === "route" ? 35 : 150)) return;
      const round = (n: number, digits: number) => Number(n.toFixed(digits));
      const point: Point = {
        at: timestamp, lat: round(coords.latitude, 6), lon: round(coords.longitude, 6),
        ...(coords.altitude !== null && { ele: round(coords.altitude, 1) }), ...(coords.speed !== null && { speed: round(coords.speed, 2) }),
      };
      const last = segments.current.at(-1)?.at(-1);
      if (last && point.at <= last.at) return;
      if (!last) onFirst(point);
      if (fresh || !last || point.at - last.at > HOLE) segments.current.push([]);
      fresh = false;
      segments.current.at(-1)!.push(point);
      setError("");
      if (Date.now() - kept > 10_000 || !last) keep();
      redraw((n) => n + 1);
      if (location === "place") navigator.geolocation.clearWatch(watch);
    }, (e) => {
      if (e.code === e.PERMISSION_DENIED) setError("Location is blocked. Allow it in the browser's settings for this page.");
    }, { enableHighAccuracy: true, maximumAge: 0 });
    // Browsers stop the GPS when the screen locks, so keep it on.
    let lock: WakeLockSentinel | undefined;
    const wake = () => {
      if (document.visibilityState === "hidden") keep();
      else if (location === "route") void navigator.wakeLock?.request("screen").then((l) => (lock = l), () => {});
    };
    wake();
    document.addEventListener("visibilitychange", wake);
    return () => {
      navigator.geolocation.clearWatch(watch);
      document.removeEventListener("visibilitychange", wake);
      void lock?.release();
      keep();
    };
  }, [wanted, location, startedAt]);

  const points = segments.current;
  return {
    error,
    segments: points,
    ...measure(points),
    last: points.at(-1)?.at(-1) ?? null,
    first: () => segments.current[0]?.[0] ?? null,
    clear: () => {
      segments.current = [];
      localStorage.removeItem(TRACK);
      setError("");
    },
  };
}
