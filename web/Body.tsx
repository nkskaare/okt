import { useMemo, useState } from "react";
import * as Plot from "@observablehq/plot";
import type { Analytics } from "../src/core/analytics.ts";
import { WEEKS_NEEDED, type Trained, type Usual } from "../src/core/hard-sets.ts";
import type { Panel } from "../src/core/views.ts";
import { BACK, FRONT, HEAD, OUTLINE, smooth } from "./body-shapes.ts";
import { INK, Numbers, PlotView } from "./Chart.tsx";
import { number, shortDay } from "./scale.ts";
import { title } from "./show.ts";
import { cx, heading, hint, section } from "./ui.ts";

type BodyPanel = Extract<Panel, { kind: "body" }>;
const NONE: Trained = { primary: 0, secondary: 0 };
/** One hue, from the background towards the accent. */
const shade = (share: number, color = "var(--accent)") => `color-mix(in oklab, ${color} ${Math.round(25 + 75 * share)}%, var(--background))`;
const MEASURES = { hard: "Hard sets", sets: "Sets", load: "Load lifted" } as const;

/** The body from both sides. `describe` is what a part is read out as. */
function Figure({ fill, describe, shown, onPick }: { fill(part: string): string; describe(part: string): string; shown: string | null; onPick(part: string | null): void }) {
  return (
    <div className="grid grid-cols-2 text-center">
      {([["Front", FRONT], ["Back", BACK]] as const).map(([side, shapes]) => (
        <div key={side}>
          <svg viewBox="-44 2 88 205" className="mx-auto max-h-112 w-full" role="group" aria-label={side} onPointerLeave={(e) => e.pointerType === "mouse" && onPick(null)}>
            {[1, -1].map((x) => (
              <g key={x} transform={`scale(${x} 1)`}>
                <path d={smooth(OUTLINE)} fill="var(--panel)" />
                <ellipse {...HEAD} fill="var(--panel)" />
              </g>
            ))}
            {shapes.map(([part, points]) => (
              <g key={part} role="img" aria-label={`${title(part)}: ${describe(part)}`} fill={fill(part)}
                stroke={part === shown ? "var(--text)" : "none"} strokeWidth={0.8} onPointerEnter={() => onPick(part)} onClick={() => onPick(part)}>
                {[1, -1].map((x) => <path key={x} transform={`scale(${x} 1)`} d={smooth(points)} />)}
              </g>
            ))}
          </svg>
          <small>{side}</small>
        </div>
      ))}
    </div>
  );
}

export function Body({ a, panel, onPanel }: { a: Analytics; panel: BodyPanel; onPanel(panel: BodyPanel): void }) {
  const { measure = a.hardSets.sets ? "hard" : "sets" } = panel;
  // Hard sets are weighted, so they can be added together.
  const secondary = measure === "hard" || !!panel.secondary;
  const [picked, setPicked] = useState<string | null>(null);
  const parts = useMemo(() => a.bodyParts.map((p) => ({ part: p.part, ...p[measure] })).filter((p) => p.primary || p.secondary)
    .sort((x, y) => y.primary - x.primary || y.secondary - x.secondary), [a, measure]);
  const byPart = new Map(parts.map((p) => [p.part, p]));
  const show = (value: number) => number(measure === "load" ? Math.round(value) : measure === "hard" ? Math.round(value * 10) / 10 : value);
  const unit = measure === "load" ? " kg" : "";
  const shownOf = (part: string) => {
    const { primary, secondary: also } = byPart.get(part) ?? NONE;
    return primary + (secondary ? also : 0);
  };
  const most = Math.max(0, ...parts.map((p) => shownOf(p.part)));
  const describe = (part: string) => {
    const { primary, secondary: also } = byPart.get(part) ?? NONE;
    return `${show(primary)}${unit} main, ${show(also)}${unit} also trained`;
  };
  const top = parts.reduce<string | null>((best, p) => (best === null || shownOf(p.part) > shownOf(best) ? p.part : best), null);
  const shown = picked ?? top;

  const options = useMemo((): Plot.PlotOptions => ({
    marginLeft: 116, marginRight: 116,
    x: { axis: null }, y: { label: null, domain: parts.map((p) => title(p.part)), tickSize: 0 },
    color: { domain: ["Main", "Also trained"], range: [INK.data, INK.light], legend: true },
    marks: [
      Plot.barX(parts.flatMap((p) => [{ part: title(p.part), value: p.primary, as: "Main" }, { part: title(p.part), value: p.secondary, as: "Also trained" }]), { x: "value", y: "part", fill: "as", insetTop: 3, insetBottom: 3 }),
      Plot.text(parts, { y: (p) => title(p.part), text: (p) => `${show(p.primary)} + ${show(p.secondary)}`, frameAnchor: "right", textAnchor: "end", dx: 112, fill: INK.text }),
    ],
  }), [parts, measure]);

  return (
    <section className={section}>
      <div className={cx(heading, "flex-wrap gap-y-2")}>
        <h2>{MEASURES[measure]} by body part</h2>
        <div className="flex flex-wrap gap-2">
          <select className="w-auto" aria-label="What to add up" value={measure} onChange={(e) => onPanel({ ...panel, measure: e.target.value as typeof measure })}>
            {Object.entries(MEASURES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          {measure !== "hard" && <select className="w-auto" aria-label="What to colour" value={secondary ? "all" : "main"} onChange={(e) => onPanel({ ...panel, secondary: e.target.value === "all" })}>
            <option value="main">Main</option><option value="all">Main and also trained</option>
          </select>}
        </div>
      </div>
      {parts.length === 0 ? <p className={hint}>None in this period.</p> : (
        <>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <figure className="grid content-start gap-3">
              <figcaption className="min-h-12" aria-live="polite"><strong>{title(shown!)}</strong><small className="block">{describe(shown!)}</small></figcaption>
              <Figure shown={shown} onPick={setPicked} describe={describe} fill={(part) => (shownOf(part) ? shade(shownOf(part) / most) : "var(--line)")} />
              {most > 0 && (
                <div className="mx-auto flex items-center gap-2 text-xs text-muted">
                  <span className="size-3 bg-line" /> None
                  <span className="ml-3">Less</span><span className="h-3 w-28" style={{ background: `linear-gradient(to right in oklab, ${shade(0)}, ${shade(1)})` }} /><span>{show(most)}{unit}</span>
                </div>
              )}
            </figure>
            <PlotView options={options} label={`${MEASURES[measure]} by body part`} height={parts.length * 24 + 40} />
          </div>
          {measure === "hard" ? (
            <p className={hint}>A set to failure counts as 1, and half as much for every 5 reps you had left, judged by your best lift in the 12 weeks up to it. Body parts an exercise also trains get half. Warm-ups and endurance, such as running, are not in it.
              {a.hardSets.assumed > 0 && ` For ${a.hardSets.assumed} of ${a.hardSets.sets} sets the load, the reps or your best is not known, so 2 reps left are assumed.`}</p>
          ) : (
            <p className={hint}>{measure === "load" ? "Load × reps" : "Sets"} without warm-ups, by what the exercise packs say each exercise trains. A set counts for every body part it trains.
              {measure === "load" && " Exercises without a load, such as running, are not in it."}
              {measure === "load" && a.unknownLoads > 0 && " Nor are bodyweight sets from when your body weight was not known."}</p>
          )}
          <Numbers head={["Body part", `Main${unit}`, `Also trained${unit}`]} rows={parts.map((p) => [title(p.part), show(p.primary), show(p.secondary)])} />
        </>
      )}
    </section>
  );
}

const IS = { more: "More than usual", less: "Less than usual", usual: "As usual" };
/** Two hues and a grey between them. Neither is good or bad. */
const SIDES = { more: "var(--warning)", less: "var(--accent)", usual: "var(--muted)" };
const AS_USUAL = "color-mix(in oklab, var(--muted) 45%, var(--background))";

/** The last 7 days against the weeks before. */
export function UsualBody({ usual: { weeks, parts }, to }: { usual: Usual; to: string }) {
  const [picked, setPicked] = useState<string | null>(null);
  const byPart = new Map(parts.map((p) => [p.part, p]));
  const show = (value: number) => number(Math.round(value * 10) / 10);
  const range = (p: Usual["parts"][number]) => `${show(p.low)}–${show(p.high)}`;
  const describe = (part: string) => {
    const p = byPart.get(part);
    return p ? `${IS[p.is]}. ${show(p.recent)} hard sets, usually ${range(p)}` : "Not trained";
  };
  const fill = (part: string) => {
    const p = byPart.get(part);
    if (!p) return "var(--line)";
    // Full colour at twice the usual, or at nothing.
    return p.is === "usual" ? AS_USUAL : shade(Math.min(1, Math.abs(p.recent - p.usual) / Math.max(1, p.usual)), SIDES[p.is]);
  };
  const shown = picked ?? parts[0]?.part ?? null;
  const options = useMemo((): Plot.PlotOptions => ({
    marginLeft: 116, marginRight: 132,
    x: { axis: null, zero: true }, y: { label: null, domain: parts.map((p) => title(p.part)), tickSize: 0 },
    marks: [
      Plot.ruleY(parts, { y: (p) => title(p.part), x1: "low", x2: "high", stroke: INK.line, strokeWidth: 10 }),
      Plot.tickX(parts, { y: (p) => title(p.part), x: "usual", stroke: INK.muted, strokeWidth: 2, insetTop: 7, insetBottom: 7 }),
      Plot.dot(parts, { y: (p) => title(p.part), x: "recent", r: 5, fill: (p) => SIDES[p.is as keyof typeof SIDES], stroke: INK.background, strokeWidth: 2 }),
      Plot.text(parts, { y: (p) => title(p.part), text: (p) => `${show(p.recent)} (${range(p)})${p.is === "usual" ? "" : p.is === "more" ? " ↑" : " ↓"}`, frameAnchor: "right", textAnchor: "start", dx: 12, fill: INK.text }),
    ],
  }), [parts]);
  const count = (is: keyof typeof IS) => parts.filter((p) => p.is === is).length;

  return (
    <section className={section}>
      <h2>Last 7 days compared with usual</h2>
      {weeks < WEEKS_NEEDED ? <p className={hint}>Not enough yet to say what is usual for you. It takes {WEEKS_NEEDED} whole weeks before the last 7 days, and there {weeks === 1 ? "is" : "are"} {weeks}.</p>
        : parts.length === 0 ? <p className={hint}>No strength training in the last {weeks + 1} weeks.</p> : (
          <>
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <figure className="grid content-start gap-3">
                <figcaption className="min-h-12" aria-live="polite"><strong>{title(shown!)}</strong><small className="block">{describe(shown!)}</small></figcaption>
                <Figure shown={shown} onPick={setPicked} describe={describe} fill={fill} />
                <div className="flex flex-wrap justify-center gap-x-4 text-xs text-muted">
                  {(["less", "usual", "more"] as const).map((is) => (
                    <span key={is} className="flex items-center gap-2"><span className="size-3" style={{ background: is === "usual" ? AS_USUAL : SIDES[is] }} />{IS[is]} ({count(is)})</span>
                  ))}
                  <span className="flex items-center gap-2"><span className="size-3 bg-line" />Not trained</span>
                </div>
              </figure>
              <PlotView options={options} label="Hard sets in the last 7 days compared with usual" height={parts.length * 24 + 40} />
            </div>
            <p className={hint}>Hard sets in the 7 days to {shortDay(to, true)}. The bar is what most of the {weeks} weeks before were within, and the line is the middle one. It says what has changed, not whether that is good, and endurance is not in it.</p>
            <Numbers head={["Body part", "Last 7 days", "Middle week", "Usually", ""]} rows={parts.map((p) => [title(p.part), show(p.recent), show(p.usual), range(p), IS[p.is]])} />
          </>
        )}
    </section>
  );
}
