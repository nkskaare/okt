import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import { lazy, StrictMode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Settings as SettingsIcon } from "lucide-react";
import { createRoot } from "react-dom/client";
import { Definitions } from "../src/core/definitions.ts";
import { flatEntries } from "../src/core/sets.ts";
import type { StoredSession } from "../src/core/types.ts";
import type { View } from "../src/core/views.ts";
import { api, Offline, reachable, type Overview } from "./api.ts";
import { useLookForServer } from "./contact.ts";
import { useKept } from "./kept.ts";
import { useLive } from "./live.ts";
import { Logs } from "./Logs.tsx";
import { Clock, LiveScreen, Start } from "./Record.tsx";
import { Review, type Open } from "./Review.tsx";
import { Settings } from "./Settings.tsx";
import { applyStoredTheme } from "./use-theme.ts";
import "./style.css";
import { cx, error as errorText, hint, page as pageLook } from "./ui.ts";

// These bring the chart library, which recording does not need.
const AnalyticsPage = lazy(async () => ({ default: (await import("./Analytics.tsx")).AnalyticsPage }));
const SessionPage = lazy(async () => ({ default: (await import("./Session.tsx")).SessionPage }));

/** What the server said last, so a session can be recorded without it. */
interface Known {
  overview: Overview;
  logged: string[];
  tags: string[];
  places: string[];
}
const KNOWN = "known";
/** Only for the build that kept it, since another may expect something else. */
const BUILD = import.meta.url.replace(/\?.*/, "");
function lastKnown(): Known | null {
  try {
    const { build, ...known } = JSON.parse(localStorage.getItem(KNOWN) ?? "") as Known & { build: string };
    return build === BUILD ? known : null;
  } catch {
    return null;
  }
}
function keepKnown(known: Known) {
  try {
    localStorage.setItem(KNOWN, JSON.stringify({ build: BUILD, ...known }));
  } catch {
    // No room. The session being recorded needs it more.
    localStorage.removeItem(KNOWN);
  }
}

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const read = () => setHash(location.hash);
    addEventListener("hashchange", read);
    return () => removeEventListener("hashchange", read);
  }, []);
  return hash;
}

const TAB = "-mb-px flex items-center border-b-2 border-transparent px-4 text-muted no-underline aria-[current=page]:border-accent aria-[current=page]:font-semibold aria-[current=page]:text-ink";

function App() {
  const hash = useHash();
  const page = hash === "#logs" ? "logs" : hash === "#settings" ? "settings" : hash === "#analytics" ? "analytics" : hash.startsWith("#session/") ? "session" : "record";
  const logs = page === "logs";
  const [known, setKnown] = useState(lastKnown);
  const { overview = null, logged = [], tags = [], places = [] } = known ?? {};
  const [away, setAway] = useState(false);
  /** Counts up when the server is back, so the page shown is loaded again. */
  const [visit, setVisit] = useState(0);
  /** A new session that is over but not saved. */
  const [open, setOpen] = useKept<Open | null>("open", null);
  const [editing, setEditing] = useState<Open | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const recording = useLive();

  /** Run one thing at a time and show what goes wrong. */
  const run = useCallback(async (what: string, action: () => Promise<void>) => {
    setBusy(what);
    setError("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }, []);
  const reload = useCallback(async () => {
    if (!(await reachable())) throw new Offline();
    const [overview, sessions] = await Promise.all([api.overview(), api.sessions(200)]);
    const uses = Map.groupBy(sessions.flatMap((s) => flatEntries(s.session.entries).flatMap((e) => e.tags ?? [])), (t) => t);
    const known: Known = {
      overview,
      logged: sessions.flatMap((s) => s.session.sport ?? []),
      tags: [...uses].sort((a, b) => b[1].length - a[1].length).map(([t]) => t),
      places: [...new Set(sessions.flatMap((s) => s.session.place ?? []))],
    };
    setKnown(known);
    keepKnown(known);
    setAway(false);
  }, []);
  /** With what was known last there is no need to wait. */
  const refresh = useCallback(() => reload().catch((e: Error) => (e instanceof Offline ? setAway(true) : setError(e.message))), [reload]);
  const hasKnown = known !== null;
  useEffect(() => void (hasKnown ? refresh() : run("Loading", reload)), []);
  useLookForServer(away, () => void refresh().then(() => { setError(""); setVisit((n) => n + 1); }));
  useEffect(() => {
    setError("");
    scrollTo(0, 0);
  }, [page, open === null, editing === null]);

  /** One at a time, so the last change is the one that is kept. */
  const saving = useRef(Promise.resolve());
  const saveViews = useCallback((views: View[]) => {
    setKnown((known) => {
      const next = { ...known!, overview: { ...known!.overview, views } };
      keepKnown(next);
      return next;
    });
    saving.current = saving.current.then(() => api.setViews(views)).then(() => setError(""), (e: Error) => setError(`The view was not saved. ${e.message}`));
  }, []);

  const definitionsOf = useMemo(() => {
    const cache = new Map<string, Definitions>();
    return (logId?: string) => {
      const pins = overview?.logs.find((l) => l.id === logId)?.packs ?? overview?.pins ?? [];
      const key = pins.join();
      if (!cache.has(key)) cache.set(key, new Definitions(pins.map((pin) => overview!.packs.find((p) => `${p.pack}@${p.version}` === pin)!)));
      return cache.get(key)!;
    };
  }, [overview]);

  const shared = { overview: overview!, busy, run };
  const edit = (stored: StoredSession) => {
    setEditing({ session: stored.session, stored, questions: [], aliases: [], problems: [], unsaid: [], said: [] });
    location.hash = "#logs";
  };
  const saved = async () => {
    await reload();
    location.hash = "#logs";
  };
  return (
    <>
      <header className="sticky top-0 z-10 flex min-h-11 items-center justify-between border-b border-line bg-background pr-1 text-sm">
        <nav aria-label="Mode" className="flex self-stretch">
          <a className={TAB} href="#record" aria-current={page === "record" ? "page" : undefined}>Record</a>
          <a className={TAB} href="#analytics" aria-current={page === "analytics" ? "page" : undefined}>Analytics</a>
          <a className={TAB} href="#logs" aria-current={logs || page === "session" ? "page" : undefined}>Logs</a>
        </nav>
        <div className="flex items-center gap-2">
          {page !== "record" && <Clock recording={recording} />}
          <a className="grid size-11 place-items-center text-muted aria-[current=page]:text-accent" href="#settings" aria-label="Settings" title="Settings" aria-current={page === "settings" ? "page" : undefined}><SettingsIcon size={20} aria-hidden="true" /></a>
        </div>
      </header>
      {error && <p className={cx(errorText, "sticky top-11 z-10 mx-auto max-w-184 bg-background px-4 py-3")} role="alert">{error}{!overview && <> <button onClick={() => void run("Loading", reload)}>Try again</button></>}</p>}
      {away && overview && !error && page === "record" && !recording.live && <p className={cx(hint, "mx-auto max-w-184 px-4 pt-4")} role="status">No contact with the server. You can record as usual, and save when it is back.</p>}
      {!overview ? !error && <main className={pageLook}><p role="status">Loading…</p></main>
        : page === "settings" ? <Settings {...shared} reload={reload} />
        : page === "analytics" ? <Suspense><AnalyticsPage key={visit} overview={overview} logged={logged} run={run} onViews={saveViews} /></Suspense>
        : page === "session" ? <Suspense><SessionPage key={`${hash} ${visit}`} {...shared} id={hash.slice("#session/".length)} definitionsOf={definitionsOf} onEdit={edit} /></Suspense>
        : logs ? (
          editing ? <Review {...shared} knownTags={tags} open={editing} setOpen={setEditing} definitions={definitionsOf(editing.stored?.logId)} onSaved={saved} />
            : <Logs key={visit} {...shared} busy={!!busy} definitionsOf={definitionsOf}
              onEdit={edit} onReading={reload} />
        ) : recording.live ? <LiveScreen {...shared} recording={recording} definitions={definitionsOf()} setOpen={setOpen} places={places} />
          : open ? <Review {...shared} knownTags={tags} open={open} setOpen={setOpen} definitions={definitionsOf()} onSaved={saved} />
            : <Start {...shared} recording={recording} setOpen={setOpen} logged={logged} />}
    </>
  );
}

// Browsers only allow this over HTTPS and on localhost.
if (import.meta.env.PROD) {
  // Asking for the update at once keeps the copy on the phone as new as the page.
  void navigator.serviceWorker?.register("/sw.js").then((worker) => worker.update()).catch(() => {});
}
applyStoredTheme();
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
