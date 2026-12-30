/** Only for suggestions and spelling. Any other sport is just as fine. */
const COMMON = [
  "strength", "running", "cycling", "x_country_skiing", "climbing", "football", "swimming", "hiking", "walking", "rowing", "yoga", "pilates", "mobility",
  "handball", "basketball", "volleyball", "tennis", "padel", "badminton", "squash", "golf", "dance", "boxing", "judo", "alpine_skiing", "snowboarding", "skating", "kayaking", "surfing", "crossfit", "orienteering",
];
const NAMES: Record<string, string> = { x_country_skiing: "Cross-country skiing" };

export const sportName = (id: string) => NAMES[id] ?? id.replaceAll("_", " ").replace(/^./u, (c) => c.toUpperCase());

const plain = (text: string) => text.trim().toLowerCase().replace(/[\s_-]+/g, "_");
/** How a sport is stored, so "Trail running" and "trail  running" are the same one. */
export function sportId(text: string): string {
  const id = plain(text);
  return Object.keys(NAMES).find((known) => plain(NAMES[known]!) === id) ?? id;
}

/** Letters to add, remove, change or swap to get from one word to the other. */
function typos(a: string, b: string): number {
  const rows = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const swapped = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? rows[i - 2]![j - 2]! + 1 : Infinity;
      row.push(Math.min(rows[i - 1]![j]! + 1, row[j - 1]! + 1, rows[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1), swapped));
    }
    rows.push(row);
  }
  return rows[a.length]![b.length]!;
}

export interface Suggestions {
  /** Ids, the best first. */
  matches: string[];
  /** A known sport this is probably a misspelling of. */
  meant: string | null;
  isNew: boolean;
}

/** `logged` is the sport of every earlier session, newest first. */
export function suggestSports(text: string, logged: string[]): Suggestions {
  const count = new Map<string, number>();
  for (const sport of logged) count.set(sport, (count.get(sport) ?? 0) + 1);
  // The sort is stable, so the most recent comes first among equals.
  const mine = [...count.keys()].sort((a, b) => count.get(b)! - count.get(a)!);
  const known = [...new Set([...mine, ...COMMON])];
  const id = sportId(text);
  if (!id || known.includes(id)) return { matches: (mine.length ? mine : COMMON).filter((s) => s !== id).slice(0, 4), meant: null, isNew: false };

  const names = known.map((sport) => ({ sport, name: plain(sportName(sport)) }));
  const starts = names.filter(({ name }) => name.startsWith(id));
  const words = names.filter(({ name }) => !name.startsWith(id) && name.includes(`_${id}`));
  const matches = [...starts, ...words].map(({ sport }) => sport).slice(0, 4);
  const allowed = id.length < 4 ? 0 : id.length < 7 ? 1 : 2;
  const close = names.map(({ sport, name }) => ({ sport, off: typos(id, name) })).filter(({ off }) => off <= allowed).sort((a, b) => a.off - b.off);
  return { matches, meant: matches.length ? null : close[0]?.sport ?? null, isNew: !matches.length && !close.length };
}
