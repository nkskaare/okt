import { useEffect, useState } from "react";

// Økt as an app on the Home Screen. iOS has its own ways there.

/** Only Safari's engine on phones and tablets has `standalone`. An iPad says it is a Mac. */
const { standalone } = navigator as Navigator & { standalone?: boolean };
const onIos = standalone !== undefined && navigator.maxTouchPoints > 1;
export const installedOnIos = onIos && standalone === true;
export const canAddToHomeScreen = onIos && !standalone;

/** Asks the browser not to clear a session going on when the phone runs low on space. Only when installed, since Firefox asks the user. */
export function keepStorage() {
  if (installedOnIos || matchMedia("(display-mode: standalone)").matches) void navigator.storage?.persist?.().catch(() => {});
}

/** True when a newer version is ready. An installed app can stay open for weeks, so it looks each time it is brought back. */
export function useNewVersion(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // Browsers only allow this over HTTPS and on localhost.
    const workers = navigator.serviceWorker;
    if (!import.meta.env.PROD || !workers) return;
    const look = () => {
      if (document.visibilityState === "visible") void workers.register("/sw.js").then((worker) => worker.update()).catch(() => {});
    };
    // The page itself may already be the new one, since it is loaded from the server first.
    const changed = () => void fetch("/").then((r) => r.text()).then((page) => setReady(!page.includes(new URL(import.meta.url).pathname))).catch(() => {});
    look();
    document.addEventListener("visibilitychange", look);
    workers.addEventListener("controllerchange", changed);
    return () => {
      document.removeEventListener("visibilitychange", look);
      workers.removeEventListener("controllerchange", changed);
    };
  }, []);
  return ready;
}
