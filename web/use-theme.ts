import { useEffect, useState } from "react";
import { COLOR_NAMES, contrast, luminance, parseTheme, THEMES, type Colors } from "./themes.ts";

export interface Choice {
  /** A theme's name, "System" or "Custom". */
  name: string;
  custom: Colors;
}

const prefersDark = matchMedia("(prefers-color-scheme: dark)");
export const colorsOf = ({ name, custom }: Choice): Colors => (name === "Custom" ? custom : THEMES[name] ?? THEMES[prefersDark.matches ? "Dark" : "Light"]!);

function apply(colors: Colors) {
  const { style } = document.documentElement;
  for (const name of COLOR_NAMES) style.setProperty(`--${name}`, colors[name]);
  style.setProperty("--on-accent", contrast("#ffffff", colors.accent) >= contrast("#000000", colors.accent) ? "#ffffff" : "#000000");
  style.colorScheme = luminance(colors.background) < 0.2 ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", colors.background);
}

const KEY = "theme";
function load(): Choice {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "") as Choice;
    const custom = parseTheme(JSON.stringify(stored.custom));
    if (custom && typeof stored.name === "string") return { name: stored.name, custom };
  } catch {
    // Nothing stored, or not by this version.
  }
  return { name: "System", custom: THEMES.Light! };
}
/** Before anything is drawn, so the page does not flash. */
export const applyStoredTheme = () => apply(colorsOf(load()));

export function useTheme() {
  const [choice, setChoice] = useState(load);
  useEffect(() => {
    const show = () => apply(colorsOf(choice));
    show();
    localStorage.setItem(KEY, JSON.stringify(choice));
    prefersDark.addEventListener("change", show);
    return () => prefersDark.removeEventListener("change", show);
  }, [choice]);
  return [choice, setChoice] as const;
}
