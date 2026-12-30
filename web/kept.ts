import { useCallback, useEffect, useRef, useState } from "react";

/**
 * State that survives closing the page. The ref is always the newest value,
 * also for work that started before the last render.
 */
export function useKept<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? "") as T;
    } catch {
      return initial;
    }
  });
  const latest = useRef(value);
  const update = useCallback((next: T | ((now: T) => T)) => {
    latest.current = next instanceof Function ? next(latest.current) : next;
    setValue(latest.current);
  }, []);
  useEffect(() => localStorage.setItem(key, JSON.stringify(value)), [key, value]);
  return [value, update, latest] as const;
}
