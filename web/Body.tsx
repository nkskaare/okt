import { useMemo, useState } from "react";
import * as Plot from "@observablehq/plot";
import type { Analytics, Trained } from "../src/core/analytics.ts";
import type { Panel } from "../src/core/views.ts";
import { BACK, FRONT, HEAD, OUTLINE, smooth } from "./body-shapes.ts";
import { INK, Numbers, PlotView } from "./Chart.tsx";
import { number } from "./scale.ts";
import { title } from "./show.ts";
import { cx, heading, hint, section } from "./ui.ts";

type BodyPanel = Extract<Panel, { kind: "body" }>;
const NONE: Trained = { primary: 0, secondary: 0 };
/** One hue, from the background towards the accent. */
const shade = (share: number) => `color-mix(in oklab, var(--accent) ${Math.round(25 + 75 * share)}%, var(--background))`;

export function Body({ a, panel, onPanel }: { a: Analytics; panel: BodyPanel; onPanel(panel: BodyPanel): void }) {
  const { measure = "sets", secondary = false } = panel;
  const [picked, setPicked] = useState<string | null>(null);
  const parts = useMemo(() => a.bodyParts.map((p) => ({ part: p.part, ...p[measure] })).filter((p) => p.primary || p.secondary)
    .sort((x, y) => y.primary - x.primary || y.secondary - x.secondary), [a, measure]);
  const byPart = new Map(parts.map((p) => [p.part, p]));
  const show = (value: number) => number(measure === "load" ? Math.round(value) : value);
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
        <h2>{measure === "load" ? "Load by body part" : "Sets by body part"}</h2>
        <div className="flex flex-wrap gap-2">
          <select className="w-auto" aria-label="What to add up" value={measure} onChange={(e) => onPanel({ ...panel, measure: e.target.value as "sets" | "load" })}>
            <option value="sets">Sets</option><option value="load">Load lifted</option>
          </select>
          <select className="w-auto" aria-label="What to colour" value={secondary ? "all" : "main"} onChange={(e) => onPanel({ ...panel, secondary: e.target.value === "all" })}>
            <option value="main">Main</option><option value="all">Main and also trained</option>
          </select>
        </div>
      </div>
      {parts.length === 0 ? <p className={hint}>None in this period.</p> : (
        <>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <figure className="grid content-start gap-3">
              <figcaption className="min-h-12" aria-live="polite"><strong>{title(shown!)}</strong><small className="block">{describe(shown!)}</small></figcaption>
              <div className="grid grid-cols-2 text-center">
                {([["Front", FRONT], ["Back", BACK]] as const).map(([side, shapes]) => (
                  <div key={side}>
                    <svg viewBox="-44 2 88 205" className="mx-auto max-h-112 w-full" role="group" aria-label={side} onPointerLeave={(e) => e.pointerType === "mouse" && setPicked(null)}>
                      {[1, -1].map((x) => (
                        <g key={x} transform={`scale(${x} 1)`}>
                          <path d={smooth(OUTLINE)} fill="var(--panel)" />
                          <ellipse {...HEAD} fill="var(--panel)" />
                        </g>
                      ))}
                      {shapes.map(([part, points]) => {
                        const value = shownOf(part);
                        return (
                          <g key={part} role="img" aria-label={`${title(part)}: ${describe(part)}`} fill={value ? shade(value / most) : "var(--line)"}
                            stroke={part === shown ? "var(--text)" : "none"} strokeWidth={0.8} onPointerEnter={() => setPicked(part)} onClick={() => setPicked(part)}>
                            {[1, -1].map((x) => <path key={x} transform={`scale(${x} 1)`} d={smooth(points)} />)}
                          </g>
                        );
                      })}
                    </svg>
                    <small>{side}</small>
                  </div>
                ))}
              </div>
              {most > 0 && (
                <div className="mx-auto flex items-center gap-2 text-xs text-muted">
                  <span className="size-3 bg-line" /> None
                  <span className="ml-3">Less</span><span className="h-3 w-28" style={{ background: `linear-gradient(to right in oklab, ${shade(0)}, ${shade(1)})` }} /><span>{show(most)}{unit}</span>
                </div>
              )}
            </figure>
            <PlotView options={options} label={`${measure === "load" ? "Load" : "Sets"} by body part`} height={parts.length * 24 + 40} />
          </div>
          <p className={hint}>{measure === "load" ? "Load × reps" : "Sets"} without warm-ups, by what the exercise packs say each exercise trains. A set counts for every body part it trains.
            {measure === "load" && " Exercises without a load, such as running, are not in it."}
            {measure === "load" && a.unknownLoads > 0 && " Nor are bodyweight sets from when your body weight was not known."}</p>
          <Numbers head={["Body part", `Main${unit}`, `Also trained${unit}`]} rows={parts.map((p) => [title(p.part), show(p.primary), show(p.secondary)])} />
        </>
      )}
    </section>
  );
}
