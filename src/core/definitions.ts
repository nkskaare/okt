import type { Exercise, Pack, Scale } from "./types.ts";

/** Looks up full IDs in a log's pinned packs. */
export class Definitions {
  readonly packs: Pack[];
  constructor(packs: Pack[]) {
    this.packs = packs;
  }
  exercise = (id: string): Exercise | undefined => this.find("exercises", id);
  scale = (id: string): Scale | undefined => this.find("scales", id);

  private find<S extends "exercises" | "scales">(section: S, id: string) {
    const [name, item] = id.split("/") as [string, string];
    const items = this.packs.find((p) => p.pack === name)?.[section] as Record<string, never> | undefined;
    return items && Object.hasOwn(items, item) ? items[item] : undefined;
  }
}
