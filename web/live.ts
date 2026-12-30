import { useCallback, useEffect, useRef, useState } from "react";
import type { Alias, Session } from "../src/core/types.ts";
import { stampEnd } from "../src/core/sets.ts";
import { instantIn } from "../src/core/time.ts";
import { measure, metresBetween, type Point } from "../src/core/track.ts";
import { api, Offline, reachable, timeZone, whileReachable } from "./api.ts";
import { useKept } from "./kept.ts";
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
  bodyMass?: number;
  aliases: Alias[];
  questions: string[];
  unsaid: string[];
  messages: Message[];
  /** The session before the last message. */
  before: Pick<Live, "session" | "bodyMass"> | null;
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

  /** Look for the server until it is back. */
  const going = live !== null;
  useEffect(() => {
    if (!offline || !going) return;
    const look = () => void reachable().then((yes) => yes && setOffline(false));
    const timer = setInterval(look, 10_000);
    addEventListener("online", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(timer);
      removeEventListener("online", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [offline, going]);

  /** One message at a time, in the order they were said. */
  useEffect(() => {
    const message = live?.messages.find((m) => m.status !== "done");
    if (!live || offline || message?.status !== "waiting" || working.current) return;
    working.current = true;
    const stillOn = () => latest.current?.startedAt === live.startedAt;
    void (async () => {
      if (!(await reachable())) throw new Offline();
      let { text } = message;
      if (!text) {
        const said = audio.current.get(message.id) ?? await keptSound(message.id).catch(() => null);
        if (!said) throw new Error("The sound was lost when the page closed. Say it again.");
        text = (await whileReachable(api.transcribe(said))).text.trim();
        if (!text) throw new Error("Nothing was heard. Say it again.");
        changeMessage(message.id, { text });
        audio.current.delete(message.id);
        void dropSound(message.id).catch(() => {});
      }
      // Reading takes a while. If a number was corrected by hand meanwhile, read it again with that in place.
      for (;;) {
        if (!stillOn()) return;
        const { session, bodyMass, questions } = latest.current!;
        const asked = [...questions, ...(message.about ? [`This is selected on screen: ${message.about}`] : [])];
        const draft = await whileReachable(api.interpret([...asked.map((q) => ({ from: "app" as const, text: q })), { from: "user", text }], session));
        if (!stillOn()) return;
        if (latest.current!.session !== session) continue;
        if (draft.problems.length) throw new Error(draft.problems.map((p) => p.message).join(" "));
        change((now) => ({
          session: stampEnd(session, draft.session, instantIn(new Date(message.at), timeZone)), bodyMass: draft.bodyMass ?? bodyMass,
          before: { session, bodyMass }, questions: draft.questions, unsaid: draft.unsaid,
          aliases: [...now.aliases.filter((a) => !draft.aliases.some((b) => b.name === a.name)), ...draft.aliases],
        }));
        changeMessage(message.id, { status: "done" });
        return;
      }
    })().catch((e: Error) => {
      // Without contact the message just waits. It is sent when the server is back.
      if (e instanceof Offline) setOffline(true);
      else if (stillOn()) changeMessage(message.id, { status: "failed", error: e.message });
    })
      .finally(() => {
        working.current = false;
        setTurn((n) => n + 1);
      });
  }, [live, turn, offline, latest, change, changeMessage]);

  const send = useCallback((what: string | Blob, about?: string, at = Date.now()) => {
    const id = crypto.randomUUID?.() ?? String(Date.now() + Math.random());
    if (typeof what !== "string") {
      audio.current.set(id, what);
      // Without room for it, the sound is still in memory while the page is open.
      void keepSound(id, what).catch(() => {});
    }
    change((now) => ({ messages: [...now.messages, { id, at, text: typeof what === "string" ? what : "", about, status: "waiting" }] }));
  }, [change]);

  return {
    live, change, track, send, offline,
    /** Look for the server now. */
    look: () => void reachable().then((yes) => setOffline(!yes)),
    lost: () => setOffline(true),
    start: (sport: string, location: Location) => {
      const now = Date.now();
      track.clear();
      update({
        startedAt: now, pausedAt: null, paused: 0, location, aliases: [], questions: [], unsaid: [], messages: [], before: null,
        session: { id: "draft", start: instantIn(new Date(now), timeZone), ...(sport && { sport }) },
      });
    },
    pause: () => change((now) => (now.pausedAt ? {} : { pausedAt: Date.now() })),
    resume: () => change((now) => (now.pausedAt ? { pausedAt: null, finished: false, paused: now.paused + Date.now() - now.pausedAt } : {})),
    retry: (id: string) => changeMessage(id, { status: "waiting", error: undefined }),
    drop: (id: string) => {
      change((now) => ({ messages: now.messages.filter((m) => m.id !== id) }));
      void dropSound(id).catch(() => {});
    },
    undo: () => change((now) => (now.before ? { session: now.before.session, bodyMass: now.before.bodyMass, before: null, questions: [], unsaid: [], messages: now.messages.slice(0, -1) } : {})),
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
