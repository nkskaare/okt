import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as Plot from "@observablehq/plot";
import { clock, type Display } from "./scale.ts";
import { cx, heading, hint } from "./ui.ts";

/** Colours come from the theme. */
export const INK = { data: "var(--accent)", light: "color-mix(in srgb, var(--accent) 40%, var(--background))", text: "var(--text)", muted: "var(--muted)", line: "var(--line)", background: "var(--background)" };
export const TIP = { fill: "var(--panel)", stroke: INK.muted, textPadding: 8 };
/** A scale of seconds. As dates, they get ticks at 15 and 30 rather than 20 and 50. */
const seconds = (v: number) => new Date(v * 1000);
const secondsScale = { type: "utc", tickFormat: (d: Date) => clock(d.getTime() / 1000) } as const;

/** Observable Plot in React, as wide as there is room for. Keep `options` the same object while nothing changes. */
export function PlotView<T>({ options, label, height, onPick }: { options: Plot.PlotOptions; label: string; height: number; onPick?(datum: T): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!width) return;
    const plot = Plot.plot({ ariaLabel: label, width, height, ...options, style: { fontFamily: "inherit", fontSize: "12px", color: INK.muted } });
    plot.addEventListener("input", () => plot.value && onPick?.(plot.value as T));
    ref.current!.replaceChildren(plot);
    return () => plot.remove();
  }, [options, label, width, height, onPick]);
  return <div ref={ref} style={{ minHeight: height }} className="[--plot-background:var(--background)] [&_figure>div]:font-sans! [&_figure>div]:text-xs! [&_svg]:overflow-visible" />;
}

export interface Point {
  x: number | Date;
  y: number | null;
  /** When it was, or whatever else tells it apart. */
  label: string;
  /** The session it is from. */
  session?: string;
  /** A second value on the same axis, drawn as the main line. */
  mean?: number;
  /** Drawn as an outline. */
  older?: boolean;
}

/** The numbers behind a chart, newest first. */
export const Numbers = ({ head, rows }: { head: string[]; rows: ReactNode[][] }) => (
  <details>
    <summary>Table</summary>
    <div className="mt-2 max-h-80 overflow-auto"><Table head={head} rows={rows} /></div>
  </details>
);
export const Table = ({ head, rows }: { head: string[]; rows: ReactNode[][] }) => (
  <table className="text-sm">
    <thead><tr>{head.map((h, i) => <th key={i} className={cx(CELL, "font-normal text-muted")}>{h}</th>)}</tr></thead>
    <tbody>{rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j} className={CELL}>{cell}</td>)}</tr>)}</tbody>
  </table>
);
const CELL = "border-b border-line py-1 pr-5 text-right whitespace-nowrap first:text-left";

const NO_MARKS: number[] = [];

/** One series over time, or against another number. The chosen point is written out above it. */
export function Chart({ title, name, note, points, y, x, line = false, dots = true, reversed = false, column = "Date", marks = NO_MARKS }: {
  title: ReactNode; name: string; note?: ReactNode; points: Point[]; y: Display;
  /** Seconds, dates or plain numbers with this unit. */
  x: { kind: "seconds" | "date" | "number"; unit?: string; domain?: [Date, Date]; ticks?: "monday" | "month" };
  line?: boolean; dots?: boolean; reversed?: boolean; column?: string;
  /** Seconds to draw a line at. Keep it the same array while nothing changes. */
  marks?: number[];
}) {
  const [picked, setPicked] = useState<Point | null>(null);
  const options = useMemo((): Plot.PlotOptions => {
    const onY = (v: number | null | undefined) => (v === null || v === undefined ? null : y.time ? seconds(v) : y.convert(v));
    const at = { x: (p: Point) => (x.kind === "seconds" ? seconds(p.x as number) : p.x), y: (p: Point) => onY(p.y) };
    const averaged = points.some((p) => p.mean !== undefined);
    const outline = (p: Point) => !!p.older || averaged;
    const point = line ? Plot.pointerX : Plot.pointer;
    return {
      marginLeft: 48,
      x: { ...(x.kind === "seconds" ? secondsScale : x.kind === "date" ? { type: "utc" } : { tickFormat: (v: number) => `${v} ${x.unit}` }), domain: x.domain, ticks: x.ticks, label: null, inset: 6 },
      y: { ...(y.time ? secondsScale : { tickFormat: (v: number) => y.format(v) }), reverse: reversed, label: null, grid: true, ticks: 5, inset: 8, nice: false },
      marks: [
        Plot.ruleX(marks.map(seconds), { stroke: INK.light }),
        line || averaged ? Plot.line(points, { ...at, ...(averaged && { y: (p: Point) => onY(p.mean) }), stroke: INK.data, strokeWidth: 2 }) : null,
        dots ? Plot.dot(points.filter((p) => !outline(p)), { ...at, r: 4, fill: INK.data, stroke: INK.background }) : null,
        dots ? Plot.dot(points.filter(outline), { ...at, r: averaged ? 2.5 : 4, fill: INK.background, stroke: INK.data }) : null,
        // With y, a rule would start at zero and stretch the axis to it.
        Plot.ruleX(points, point({ x: at.x, py: at.y, stroke: INK.muted, strokeDasharray: "2 3" })),
        Plot.dot(points, point({ ...at, r: 5, fill: INK.data, stroke: INK.text, strokeWidth: 2 })),
      ],
    };
  }, [points, y, x, line, dots, reversed, marks]);
  // The newest is shown until another is chosen.
  const shown = picked && points.includes(picked) ? picked : points.findLast((p) => p.y !== null);
  if (!shown) return null;
  const text = (v: number) => `${y.format(y.convert(v))}${y.unit && ` ${y.unit}`}`;
  const label = (p: Point) => (p.session ? <a href={`#session/${p.session}`}>{p.label}</a> : p.label);
  const averaged = shown.mean !== undefined;
  return (
    <figure className="grid min-w-0 grid-cols-1 gap-2">
      <figcaption className={cx(heading, "flex-wrap gap-y-0")}>
        {title}
        <output><strong className="text-xl font-semibold">{text(shown.y!)}</strong> <small>{averaged && `7 day mean ${text(shown.mean!)}, `}{label(shown)}</small></output>
      </figcaption>
      <PlotView<Point> options={options} label={name} height={200} onPick={setPicked} />
      {note && <p className={hint}>{note}</p>}
      {dots && (
        <Numbers head={[column, y.unit || "Value", ...(averaged ? ["7 day mean"] : [])]}
          rows={[...points].reverse().map((p) => [label(p), y.format(y.convert(p.y!)), ...(averaged ? [y.format(y.convert(p.mean!))] : [])])} />
      )}
    </figure>
  );
}
