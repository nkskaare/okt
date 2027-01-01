export interface DiffLine {
  /** Null stands for lines that are left out. */
  kind: "+" | "-" | " " | null;
  text: string;
}

/** What changed from one text to another, line by line, with a few lines around each change. */
export function diffLines(before: string, after: string, around = 2): DiffLine[] {
  const [a, b] = [before, after].map((t) => t.trimEnd().split("\n")) as [string[], string[]];
  // How many lines the rest of the two have in common, from each pair of places.
  const common = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) common[i]![j] = a[i] === b[j] ? common[i + 1]![j + 1]! + 1 : Math.max(common[i + 1]![j]!, common[i]![j + 1]!);
  }
  const all: DiffLine[] = [];
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (i < a.length && j < b.length && a[i] === b[j]) all.push({ kind: " ", text: a[i++]! }), j++;
    else if (j >= b.length || (i < a.length && common[i + 1]![j]! >= common[i]![j + 1]!)) all.push({ kind: "-", text: a[i++]! });
    else all.push({ kind: "+", text: b[j++]! });
  }
  const shown = all.map((_, i) => all.slice(Math.max(0, i - around), i + around + 1).some((l) => l.kind !== " "));
  return all.flatMap((line, i): DiffLine[] => (shown[i] ? [line] : i === 0 || shown[i - 1] ? [{ kind: null, text: "" }] : []));
}
