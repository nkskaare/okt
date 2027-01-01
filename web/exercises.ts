import type { Pack } from "../src/core/types.ts";
import { words } from "./show.ts";
import { sportId, typos } from "./sports.ts";

export interface ExerciseChoice {
  /** pack/exercise */
  id: string;
  pack: string;
  description?: string;
}

/** Without what people write differently: capitals, hyphens and a plural s. */
const plain = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").map((w) => w.replace(/^(.*\p{L}[^s])s$/u, "$1")).join(" ");
const allowed = (word: string) => (word.length < 4 ? 0 : word.length < 7 ? 1 : 2);

/** What fits the text, the best first: by name, then by what the exercise is described as. Those for the sport come before equals. */
export function suggestExercises(text: string, packs: Pack[], sport = ""): ExerciseChoice[] {
  const own = sportId(sport) === "strength" ? "core" : sportId(sport);
  const all = [...packs].sort((a, b) => Number(b.pack === own) - Number(a.pack === own))
    .flatMap((p) => Object.entries(p.exercises ?? {}).map(([id, e]): ExerciseChoice => ({ id: `${p.pack}/${id}`, pack: p.pack, ...(e.description && { description: e.description }) })));
  const query = plain(text);
  if (!query) return all;
  const asked = query.split(" ");
  const squashed = asked.join("");
  const begins = (known: string[]) => asked.every((q) => known.some((w) => w.startsWith(q)));
  const rank = ({ id, description }: ExerciseChoice) => {
    const name = plain(words(id));
    // "pullup" and "benchpress"
    const joined = name.replaceAll(" ", "");
    if (joined === squashed) return 0;
    if (joined.startsWith(squashed)) return 1;
    if (begins(name.split(" "))) return 2;
    if (squashed.length > 2 && joined.includes(squashed)) return 3;
    return query.length > 3 && begins(plain(`${words(id)} ${description ?? ""}`).split(" ")) ? 5 : null;
  };
  const ranked = all.flatMap((choice) => {
    const at = rank(choice);
    return at === null ? [] : [{ choice, at }];
  });
  if (!ranked.some(({ at }) => at < 5)) {
    for (const choice of all) {
      const name = plain(words(choice.id));
      const close = typos(squashed, name.replaceAll(" ", "")) <= allowed(squashed) || asked.every((q) => name.split(" ").some((w) => typos(q, w) <= allowed(q)));
      if (close && !ranked.some((r) => r.choice === choice)) ranked.push({ choice, at: 4 });
    }
  }
  return ranked.sort((a, b) => a.at - b.at).map(({ choice }) => choice);
}
