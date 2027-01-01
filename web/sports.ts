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
export function typos(a: string, b: string): number {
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

/** Icons a sport can have, by their name in Lucide or in icons.ts. */
export const SPORT_ICONS = [
  "person-running", "person-walking", "footprints", "sport-shoe", "person-cycling", "person-swimming", "person-cross-country-skiing", "person-skiing", "person-climbing", "waves", "ball-wave", "kayak", "sailboat", "big-wave",
  "dumbbell", "biceps-flexed", "weight", "zap", "flame", "timer", "heart-pulse", "mountain", "mountain-snow", "snowflake", "cable-car", "ice-skate", "trees", "tent-tree", "route",
  "football", "goal", "rugby-ball", "volleyball", "basketball", "baseball", "tennis-ball", "table-tennis", "golf-ball", "bowling",
  "boxing-glove", "hand-fist", "swords", "bow-arrow", "target", "person-arms-spread", "flower", "music", "fishing-rod", "trophy", "activity",
] as const;
export type SportIconName = (typeof SPORT_ICONS)[number];

/** How words in the name of a sport begin, in English and Norwegian. The first that fits decides. */
const STEMS: [SportIconName, string][] = [
  ["rugby-ball", "american_football amerikansk_fotball rugby"],
  ["table-tennis", "table_tennis ping_pong bordtennis"],
  ["volleyball", "volley beach_volley sandvolley"],
  ["ball-wave", "water_polo vannpolo"],
  ["ice-skate", "skating figure_skat speed_skat rollerblad inline ice_hockey ishockey skøyt"],
  ["mountain-snow", "ski_tour backcountry toppt randon"],
  ["person-skiing", "alpin downhill_ski slalom telemark freeride"],
  ["snowflake", "snowboard"],
  ["person-cross-country-skiing", "x_country cross_country_ski ski skiing roller_ski rulleski langrenn biathlon skiskyting"],
  ["route", "orienteer orienter"],
  ["person-cycling", "cycl bike biking spinning sykl sykkel mtb"],
  ["person-swimming", "swim svøm"],
  ["kayak", "kayak canoe paddl row rowing packraft kajakk kano padl ro roing romaskin"],
  ["big-wave", "surf kitesurf windsurf wakeboard"],
  ["sailboat", "sail seil"],
  ["mountain", "mountaineer tindeb"],
  ["person-climbing", "climb boulder klatr buldr"],
  ["person-running", "run jog løp triathlon triatlon"],
  ["footprints", "hik trek backpack fottur tur fjelltur"],
  ["person-walking", "walk gå gange"],
  ["person-arms-spread", "yoga pilates mobil stretch tøy gymnast turn calisthenic bevegelighet"],
  ["dumbbell", "strength weight gym powerlift bodybuild lift styrke vektløft"],
  ["zap", "crossfit hiit circuit interval sirkel"],
  ["football", "football soccer futsal fotball"],
  ["goal", "handball hockey floorball bandy håndball innebandy landhockey"],
  ["basketball", "basket netball"],
  ["baseball", "baseball softball cricket"],
  ["tennis-ball", "tennis padel paddle_tennis badminton squash pickleball"],
  ["golf-ball", "golf disc_golf"],
  ["bowling", "bowl"],
  ["boxing-glove", "box boxing kickbox boks muay"],
  ["hand-fist", "judo karate taekwondo jiu mma wrestl martial aikido bryt kampsport bjj"],
  ["swords", "fenc fekt"],
  ["bow-arrow", "arch bueskyt"],
  ["target", "shoot dart skyt"],
  ["music", "danc dans ballet ballett zumba"],
  ["fishing-rod", "fish fisk"],
  ["heart-pulse", "cardio kondisjon aerobic"],
];
const WHOLE = new Set(["ro", "gå", "tur", "ski", "row", "turn", "gange", "box", "kano"]);

/** The one that was chosen, or else the one that goes with the name. A sport can be called anything, so many get the general one. */
export function iconOf(sport: string, chosen: Record<string, string> = {}): SportIconName {
  const id = sportId(sport);
  const own = Object.hasOwn(chosen, id) ? SPORT_ICONS.find((i) => i === chosen[id]) : undefined;
  const fits = (stem: string) => (WHOLE.has(stem) ? `_${id}_`.includes(`_${stem}_`) : `_${id}`.includes(`_${stem}`));
  return own ?? STEMS.find(([, stems]) => stems.split(" ").some(fits))?.[0] ?? "activity";
}

export const packName = (pack: string) => (pack === "my" ? "Your own" : pack === "core" ? "Strength" : sportName(pack));
