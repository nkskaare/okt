import { createHash } from "node:crypto";
import { parse } from "yaml";
import type { FrozenPack, Pack } from "./types.ts";

const sorted = (value: unknown): unknown =>
  Array.isArray(value) ? value.map(sorted)
  : value && typeof value === "object"
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, sorted(v)]))
    : value;

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** The hash covers what the pack says, not its comments or layout. */
export function readPack(yaml: string): FrozenPack {
  const content = parse(yaml) as Pack;
  return { id: `${content.pack}@${content.version}`, hash: sha256(JSON.stringify(sorted(content))), yaml, content };
}

/** A log is identified by its pins, so different pins always mean a different log. */
export const logIdOf = (pins: string[]) => sha256(pins.join("\n")).slice(0, 12);

export function compareVersions(a: string, b: string): number {
  const [x, y] = [a.split(".").map(Number), b.split(".").map(Number)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const difference = (x[i] ?? 0) - (y[i] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

/** The newest version of every pack, from most to least personal: my, sports, core. */
export function latestPins(packs: FrozenPack[]): string[] {
  const latest = new Map<string, Pack>();
  for (const { content } of packs) {
    const seen = latest.get(content.pack);
    if (!seen || compareVersions(content.version, seen.version) > 0) latest.set(content.pack, content);
  }
  const rank = (name: string) => (name === "my" ? 0 : name === "core" ? 2 : 1);
  return [...latest.values()]
    .sort((a, b) => rank(a.pack) - rank(b.pack) || a.pack.localeCompare(b.pack))
    .map((p) => `${p.pack}@${p.version}`);
}
