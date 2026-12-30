import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { Display } from "./scale.ts";

export interface Point {
  x: number;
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

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Arrow keys do what the pointer does. */
export const step = (e: KeyboardEvent, now: number, count: number, go: (to: number) => void) => {
  const to = { ArrowLeft: now - 1, ArrowRight: now + 1, Home: 0, End: count - 1 }[e.key];
  if (to === undefined) return;
  e.preventDefault();
  go(Math.max(0, Math.min(count - 1, to)));
};

const HEIGHT = 200;
const PAD = { top: 10, right: 12, bottom: 24, left: 48 };

/**
 * One series over time, or against another number. The chosen point is written
 * out above it, so nothing depends on hovering.
 */
export function Chart({ title, note, points, y, x, line = false, dots = true, reversed = false, column = "Date" }: {
  title: ReactNode; note?: ReactNode; points: Point[]; y: Display;
  x: { from: number; to: number; ticks(count: number): { at: number; text: string }[] };
  line?: boolean; dots?: boolean; reversed?: boolean; column?: string;
}) {
  const [ref, width] = useWidth();
  const [chosen, setChosen] = useState<number | null>(null);
  const name = useId();
  const known = points.flatMap((p, i) => (p.y === null ? [] : i));
  // The newest is shown until another is chosen.
  const active = chosen !== null && known.includes(chosen) ? chosen : known.at(-1);
  if (active === undefined) return null;
  const point = points[active]!;

  const values = points.flatMap((p) => [p.y, p.mean].filter((v) => typeof v === "number")).map((v) => y.convert(v));
  const [least, most] = [Math.min(...values), Math.max(...values)];
  const room = (most - least) * 0.08 || Math.abs(most) * 0.05 || 1;
  const [low, high] = [least - room, most + room];
  const right = width - PAD.right;
  const bottom = HEIGHT - PAD.bottom;
  const atX = (v: number) => PAD.left + (x.to > x.from ? (v - x.from) / (x.to - x.from) : 0.5) * (right - PAD.left);
  const atY = (v: number) => {
    const part = (v - low) / (high - low);
    return PAD.top + (reversed ? part : 1 - part) * (bottom - PAD.top);
  };
  const px = (p: Point) => atX(p.x);
  const py = (v: number) => atY(y.convert(v));
  const path = (read: (p: Point) => number | null | undefined) => {
    let drawing = false;
    return points.map((p) => {
      const v = read(p);
      if (v === null || v === undefined) {
        drawing = false;
        return "";
      }
      const command = `${drawing ? "L" : "M"}${px(p).toFixed(1)},${py(v).toFixed(1)}`;
      drawing = true;
      return command;
    }).join("");
  };
  const nearest = (clientX: number, clientY: number, box: DOMRect) => {
    const [mx, my] = [clientX - box.left, clientY - box.top];
    const off = (i: number) => Math.hypot(px(points[i]!) - mx, line ? 0 : py(points[i]!.y!) - my);
    setChosen(known.reduce((best, i) => (off(i) < off(best) ? i : best)));
  };
  const text = (v: number) => `${y.format(y.convert(v))}${y.unit && ` ${y.unit}`}`;
  const averaged = points.some((p) => p.mean !== undefined);
  return (
    <figure className="chart">
      <figcaption>
        <span id={name}>{title}</span>
        <output><strong>{text(point.y!)}</strong> <small>{point.mean !== undefined && `7 day mean ${text(point.mean)}, `}{point.session ? <a href={`#session/${point.session}`}>{point.label}</a> : point.label}</small></output>
      </figcaption>
      <div ref={ref} style={{ height: HEIGHT }}>
        {width > 0 && (
          <svg width={width} height={HEIGHT} role="group" aria-labelledby={name} tabIndex={0}
            onKeyDown={(e) => step(e, known.indexOf(active), known.length, (to) => setChosen(known[to]!))}
            onPointerDown={(e) => nearest(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect())}
            onPointerMove={(e) => nearest(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect())}>
            {y.ticks(low, high, 4).map((v) => (
              <g key={v}><line className="grid" x1={PAD.left} x2={right} y1={atY(v)} y2={atY(v)} /><text x={PAD.left - 8} y={atY(v) + 4} textAnchor="end">{y.format(v)}</text></g>
            ))}
            {x.ticks(Math.max(2, Math.floor(width / 90))).map(({ at, text }) => <text key={at} x={atX(at)} y={HEIGHT - 6} textAnchor={atX(at) > right - 20 ? "end" : "middle"}>{text}</text>)}
            <line className="cross" x1={px(point)} x2={px(point)} y1={PAD.top} y2={bottom} />
            {averaged ? <path d={path((p) => p.mean)} /> : line && <path d={path((p) => p.y)} />}
            {dots && points.map((p, i) => p.y !== null && <circle key={i} className={p.older || averaged ? "older" : ""} cx={px(p)} cy={py(p.y)} r={averaged ? 2.5 : 4} />)}
            <circle className="active" cx={px(point)} cy={py(point.y!)} r={5} />
          </svg>
        )}
      </div>
      {note && <p className="hint">{note}</p>}
      {dots && (
        <details>
          <summary>Table</summary>
          <div className="scroll"><table>
            <thead><tr><th>{column}</th><th>{y.unit || "Value"}</th>{averaged && <th>7 day mean</th>}</tr></thead>
            <tbody>{[...points].reverse().map((p, i) => <tr key={i}><td>{p.session ? <a href={`#session/${p.session}`}>{p.label}</a> : p.label}</td><td>{y.format(y.convert(p.y!))}</td>{averaged && <td>{y.format(y.convert(p.mean!))}</td>}</tr>)}</tbody>
          </table></div>
        </details>
      )}
    </figure>
  );
}

/** Bars from zero, for one row of several on the same scale. */
export function Bars({ values, most, active, onActive, label }: { values: number[]; most: number; active: number | null; onActive(i: number | null): void; label: string }) {
  return (
    <div className="bars" role="group" aria-label={label} tabIndex={0} onPointerLeave={(e) => e.pointerType === "mouse" && onActive(null)} onBlur={() => onActive(null)}
      onKeyDown={(e) => step(e, active ?? values.length, values.length, onActive)}>
      {values.map((v, i) => (
        <span key={i} className={i === active ? "active" : ""} onPointerEnter={() => onActive(i)} onPointerDown={() => onActive(i)}>
          <span style={{ height: v && most ? `max(2px, ${(v / most) * 100}%)` : 0 }} />
        </span>
      ))}
    </div>
  );
}
