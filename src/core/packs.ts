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

/** Below 1.0 the spec may change a version in place, and the diary follows it. */
export const isPrerelease = ({ content }: FrozenPack) => compareVersions(content.version, "1.0") < 0;

/** Names of the other packs whose exercises or scales a pack builds on. */
function neededBy({ pack, exercises = {}, scales = {} }: Pack): string[] {
  const ids = [
    ...Object.values(exercises).flatMap((e) => [e.family, ...Object.values(e.fields).map((f) => (typeof f === "object" ? f.scale : undefined))]),
    ...Object.values(scales).map((s) => s.roughly?.scale),
  ];
  return [...new Set(ids.flatMap((id) => id?.split("/")[0] ?? []))].filter((name) => name !== pack);
}

/**
 * The newest version of every pack in use, from most to least personal: my, sports,
 * core. A pack that is off still counts while one that is on builds on it.
 */
export function latestPins(packs: FrozenPack[], off: string[] = []): string[] {
  const latest = new Map<string, Pack>();
  for (const { content } of packs) {
    const seen = latest.get(content.pack);
    if (!seen || compareVersions(content.version, seen.version) > 0) latest.set(content.pack, content);
  }
  const used = new Set<Pack>();
  const use = (name: string) => {
    const pack = latest.get(name);
    if (!pack || used.has(pack)) return;
    used.add(pack);
    neededBy(pack).forEach(use);
  };
  for (const name of latest.keys()) if (!off.includes(name)) use(name);

  const rank = (name: string) => (name === "my" ? 0 : name === "core" ? 2 : 1);
  return [...used]
    .sort((a, b) => rank(a.pack) - rank(b.pack) || a.pack.localeCompare(b.pack))
    .map((p) => `${p.pack}@${p.version}`);
}
