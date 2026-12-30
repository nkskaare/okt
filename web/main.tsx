import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import { lazy, StrictMode, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Settings as SettingsIcon } from "lucide-react";
import { createRoot } from "react-dom/client";
import { Definitions } from "../src/core/definitions.ts";
import type { StoredSession } from "../src/core/types.ts";
import { api, type Overview } from "./api.ts";
import { useKept } from "./kept.ts";
import { useLive } from "./live.ts";
import { Logs } from "./Logs.tsx";
import { Clock, LiveScreen, Start } from "./Record.tsx";
import { Review, type Open } from "./Review.tsx";
import { Settings } from "./Settings.tsx";
import { applyStoredTheme } from "./use-theme.ts";
import "./style.css";

// These bring the chart library, which recording does not need.
const AnalyticsPage = lazy(async () => ({ default: (await import("./Analytics.tsx")).AnalyticsPage }));
const SessionPage = lazy(async () => ({ default: (await import("./Session.tsx")).SessionPage }));

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const read = () => setHash(location.hash);
    addEventListener("hashchange", read);
    return () => removeEventListener("hashchange", read);
  }, []);
  return hash;
}

function App() {
  const hash = useHash();
  const page = hash === "#logs" ? "logs" : hash === "#settings" ? "settings" : hash === "#analytics" ? "analytics" : hash.startsWith("#session/") ? "session" : "record";
  const logs = page === "logs";
  const [overview, setOverview] = useState<Overview | null>(null);
  const [places, setPlaces] = useState<string[]>([]);
  const [logged, setLogged] = useState<string[]>([]);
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
    const [o, sessions] = await Promise.all([api.overview(), api.sessions(200)]);
    setOverview(o);
    setLogged(sessions.flatMap((s) => s.session.sport ?? []));
    setPlaces([...new Set(sessions.flatMap((s) => s.session.place ?? []))]);
  }, []);
  useEffect(() => void run("Loading", reload), [run, reload]);
  useEffect(() => {
    setError("");
    scrollTo(0, 0);
  }, [page, open === null, editing === null]);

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
      <header className="top">
        <nav aria-label="Mode">
          <a href="#record" aria-current={page === "record" ? "page" : undefined}>Record</a>
          <a href="#analytics" aria-current={page === "analytics" ? "page" : undefined}>Analytics</a>
          <a href="#logs" aria-current={logs || page === "session" ? "page" : undefined}>Logs</a>
        </nav>
        <div>
          {page !== "record" && <Clock recording={recording} />}
          <a className="gear" href="#settings" aria-label="Settings" title="Settings" aria-current={page === "settings" ? "page" : undefined}><SettingsIcon size={20} aria-hidden="true" /></a>
        </div>
      </header>
      {error && <p className="error banner" role="alert">{error}{!overview && <> <button onClick={() => void run("Loading", reload)}>Try again</button></>}</p>}
      {!overview ? !error && <main><p role="status">Loading…</p></main>
        : page === "settings" ? <Settings {...shared} reload={reload} />
        : page === "analytics" ? <Suspense><AnalyticsPage overview={overview} run={run} /></Suspense>
        : page === "session" ? <Suspense><SessionPage key={hash} {...shared} id={hash.slice("#session/".length)} definitionsOf={definitionsOf} onEdit={edit} /></Suspense>
        : logs ? (
          editing ? <Review {...shared} open={editing} setOpen={setEditing} definitions={definitionsOf(editing.stored?.logId)} onSaved={saved} />
            : <Logs {...shared} busy={!!busy} definitionsOf={definitionsOf}
              onEdit={edit} />
        ) : recording.live ? <LiveScreen {...shared} recording={recording} definitions={definitionsOf()} setOpen={setOpen} places={places} />
          : open ? <Review {...shared} open={open} setOpen={setOpen} definitions={definitionsOf()} onSaved={saved} />
            : <Start {...shared} recording={recording} setOpen={setOpen} logged={logged} />}
    </>
  );
}

applyStoredTheme();
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
