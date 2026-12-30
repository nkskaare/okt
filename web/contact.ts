import { useEffect, useRef } from "react";
import { reachable } from "./api.ts";

/** Looks for the server every ten seconds while it is gone, and at once when the phone is back online or unlocked. */
export function useLookForServer(gone: boolean, onBack: () => void) {
  const back = useRef(onBack);
  back.current = onBack;
  useEffect(() => {
    if (!gone) return;
    let looking = true;
    const look = () => void reachable().then((yes) => yes && looking && back.current());
    const timer = setInterval(look, 10_000);
    addEventListener("online", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      looking = false;
      clearInterval(timer);
      removeEventListener("online", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [gone]);
}
