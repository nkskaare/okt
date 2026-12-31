import type { Dimensions, Range } from "./types.ts";
import { formatAmount, parseAmount } from "./units.ts";

// Targets as people write them: "8", "8-12", "8+" for at least and "≤8" for at most.

export type Target = number | Range<number>;

export function parseTarget(text: string, dimension: string, unit: string, dimensions: Dimensions): Target {
  const amount = (part: string) => parseAmount(part, dimension, unit, dimensions);
  const clean = text.trim();
  const range = clean.match(/^(.*\d)\s*(?:-|–|to)\s*([-+]?\d.*)$/);
  if (range) {
    const [from, to] = [amount(range[1]!), amount(range[2]!)];
    if (from > to) throw new Error(`"${text}" runs backwards`);
    return { from, to };
  }
  const least = clean.match(/^(?:≥|>=)\s*(.+)$|^(.+)\+$/);
  if (least) return { from: amount((least[1] ?? least[2])!) };
  const most = clean.match(/^(?:≤|<=)\s*(.+)$/);
  if (most) return { to: amount(most[1]!) };
  return amount(clean);
}

export function formatTarget(target: Target, dimension: string, showAs: string | undefined, dimensions: Dimensions): { text: string; unit: string } {
  const show = (value: number) => formatAmount(value, dimension, showAs, dimensions);
  if (typeof target === "number") return show(target);
  const { from, to } = target;
  const { unit } = show((from ?? to)!);
  if (from !== undefined && to !== undefined) return { text: `${show(from).text}–${show(to).text}`, unit };
  return { text: from !== undefined ? `${show(from).text}+` : `≤${show(to!).text}`, unit };
}

/** As parseTarget, for a scale. "6A+" and "5.10-" are levels themselves, so whole names are tried first. */
export function parseLevels(text: string, levels: string[]): string | Range<string> {
  const clean = text.trim();
  const find = (part: string) => levels.find((l) => l.toLowerCase() === part.trim().toLowerCase());
  const exact = find(clean);
  if (exact !== undefined) return exact;
  for (const { index } of clean.matchAll(/[-–]/g)) {
    const [from, to] = [find(clean.slice(0, index)), find(clean.slice(index + 1))];
    if (from === undefined || to === undefined) continue;
    if (levels.indexOf(from) > levels.indexOf(to)) throw new Error(`"${text}" runs backwards`);
    return { from, to };
  }
  const least = find(clean.replace(/^(≥|>=)|\+$/g, ""));
  if (least !== undefined && !/^(≤|<=)/.test(clean)) return { from: least };
  const most = find(clean.replace(/^(≤|<=)/, ""));
  if (most !== undefined) return { to: most };
  throw new Error(`"${text}" is not a level, or a range of them (${levels.join(", ")})`);
}
export const formatLevels = ({ from, to }: Range<string>) => (from !== undefined && to !== undefined ? `${from}–${to}` : from !== undefined ? `≥${from}` : `≤${to}`);
