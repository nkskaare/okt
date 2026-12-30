import type { Dimensions, Effort, Field } from "./types.ts";

export const dimensionOf = (field: Field) => (typeof field === "string" ? field : field.dimension);

/** Removes floating-point noise such as 0.020000000000000004. */
const tidy = (n: number) => Number(n.toPrecision(12));

function unitOf(dimension: string, unit: string, dimensions: Dimensions) {
  const units = dimensions[dimension]?.units ?? {};
  const found = units[unit];
  if (!found) {
    const known = Object.keys(units).join(", ") || "it has none";
    throw new Error(`${unit} is not a unit of ${dimension} (${known})`);
  }
  return found;
}

/**
 * Turn an amount as said, such as "35", "7,5" or "27:30", into a number in the
 * stored unit. No unit means the stored one.
 */
export function parseAmount(text: string, dimension: string, unit: string, dimensions: Dimensions): number {
  const clean = text.trim();
  if (dimension === "time" && /^\d+(:[0-5]\d){1,2}$/.test(clean)) {
    return clean.split(":").reduce((total, part) => total * 60 + Number(part), 0);
  }
  if (!/^[-+]?\d+([.,]\d+)?$/.test(clean)) throw new Error(`"${text}" is not a number`);
  const value = Number(clean.replace(",", "."));
  if (!unit) return value;
  const { factor, offset = 0 } = unitOf(dimension, unit, dimensions);
  return tidy(value * factor + offset);
}

/** Effort as said: a whole step, its name such as "hard", or a rating out of 10. */
export function parseEffort(text: string, dimensions: Dimensions): Effort {
  const steps = dimensions.effort!.steps!;
  const clean = text.trim().toLowerCase();
  const named = steps.indexOf(clean) + 1;
  const [, value, outOfTen] = clean.match(/^(\d+(?:[.,]\d+)?)( ?\/ ?10)?$/) ?? [];
  const number = named || Number(value?.replace(",", "."));
  // The spec's conversion. A bare 6 to 10 can only be out of ten.
  const effort = outOfTen || (number > steps.length && number <= 10) ? Math.ceil(number / 2) : number;
  if (!Number.isInteger(effort) || effort < 1 || effort > steps.length) throw new Error(`"${text}" is not an effort from 1 to ${steps.length}`);
  return effort as Effort;
}

/** The opposite of parseAmount: how to show a stored number, and in which unit. */
export function formatAmount(value: number, dimension: string, showAs: string | undefined, dimensions: Dimensions) {
  if (dimension === "time" && !showAs) {
    const whole = Math.floor(value);
    const [h, m, s] = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, tidy(value - Math.floor(whole / 60) * 60)];
    if (!Number.isInteger(s)) return { text: String(value), unit: "s" };
    const two = (n: number) => String(n).padStart(2, "0");
    return { text: h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`, unit: "" };
  }
  const unit = showAs ?? Object.keys(dimensions[dimension]?.units ?? {})[0] ?? "";
  if (!unit) return { text: String(value), unit };
  const { factor, offset = 0 } = unitOf(dimension, unit, dimensions);
  return { text: String(tidy((value - offset) / factor)), unit };
}
