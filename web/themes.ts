/** Everything the look depends on. style.css makes them Tailwind colours, and there are no others. */
export interface Colors {
  background: string;
  panel: string;
  text: string;
  muted: string;
  line: string;
  accent: string;
  warning: string;
  error: string;
}
const theme = (background: string, panel: string, text: string, muted: string, line: string, accent: string, warning: string, error: string): Colors =>
  ({ background, panel, text, muted, line, accent, warning, error });

export const THEMES: Record<string, Colors> = {
  Light: theme("#ffffff", "#f2f4f6", "#15181d", "#5a626e", "#dfe3e8", "#1d5fd1", "#8a5200", "#b3261e"),
  Dark: theme("#14171b", "#1d2126", "#e6e9ed", "#9ba4b0", "#30363e", "#7aabff", "#f0b354", "#ff8a7d"),
  Black: theme("#000000", "#101010", "#f0f0f0", "#a0a0a0", "#2a2a2a", "#8ab4ff", "#ffc266", "#ff8f85"),
  "High contrast": theme("#ffffff", "#f4f4f4", "#000000", "#333333", "#767676", "#0033aa", "#5c3700", "#8a0000"),
  "Solarized Light": theme("#fdf6e3", "#eee8d5", "#073642", "#4f646b", "#d9d2bd", "#1a659c", "#7d5b00", "#b32420"),
  "Solarized Dark": theme("#002b36", "#073642", "#eee8d5", "#9fb0b2", "#17505e", "#6cb8ee", "#e0b030", "#ff9287"),
  Nord: theme("#2e3440", "#3b4252", "#eceff4", "#c0c8d6", "#4c566a", "#9bcddb", "#ebcb8b", "#f0a9b0"),
  Gruvbox: theme("#282828", "#32302f", "#ebdbb2", "#bdae93", "#504945", "#9fc4b7", "#fabd2f", "#ff8372"),
};
export const COLOR_NAMES = Object.keys(THEMES.Light!) as (keyof Colors)[];

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
export const luminance = (hex: string) => {
  const [r, g, b] = channels(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}
/** Colours used for text that are hard to read on the background or a panel. */
export const hardToRead = (c: Colors) => (["text", "muted", "accent", "warning", "error"] as const)
  .filter((name) => Math.min(contrast(c[name], c.background), contrast(c[name], c.panel)) < 4.5);

/** Null unless it is a complete theme. */
export function parseTheme(text: string): Colors | null {
  try {
    const given = JSON.parse(text) as Record<string, unknown>;
    const colors = COLOR_NAMES.map((name) => [name, given[name]] as const);
    return colors.every(([, c]) => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c)) ? Object.fromEntries(colors) as unknown as Colors : null;
  } catch {
    return null;
  }
}
