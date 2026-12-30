import { useEffect, useMemo, useState } from "react";
import * as Plot from "@observablehq/plot";
import type { Analytics, Metric, Period, Sum } from "../src/core/analytics.ts";
import { api, type Overview } from "./api.ts";
import { Chart, INK, Numbers, PlotView, TIP, type Point } from "./Chart.tsx";
import { Labelled } from "./Editor.tsx";
import { useKept } from "./kept.ts";
import type { Run } from "./Logs.tsx";
import { displayOf, hours, levelDisplay, number, shortDay, paceIn } from "./scale.ts";
import { dimensionName, title, words } from "./show.ts";
import { sportName } from "./sports.ts";
import { cx, heading, hint, page, section } from "./ui.ts";

const PERIODS: [Period, string][] = [["4w", "4 weeks"], ["13w", "13 weeks"], ["1y", "1 year"], ["all", "All"]];
const SUMS: { id: Sum; name: string; unit: string; show(value: number): string }[] = [
  { id: "sessions", name: "Sessions", unit: "", show: number },
  { id: "time", name: "Time", unit: "h:min", show: hours },
  { id: "distance", name: "Distance", unit: "km", show: (v) => number(v / 1000) },
  { id: "load", name: "Load lifted", unit: "kg", show: (v) => number(Math.round(v)) },
];
const DAY = 86_400_000;

export function AnalyticsPage({ overview, run }: { overview: Overview; run: Run }) {
  const [period, setPeriod] = useKept<Period>("period", "13w");
  const [data, setData] = useState<{ period: Period; analytics: Analytics } | null>(null);
  useEffect(() => {
    let wanted = true;
    void run("Loading", async () => {
      const analytics = await api.analytics(period);
      if (wanted) setData({ period, analytics });
    });
    return () => void (wanted = false);
  }, [run, period]);
  const a = data?.analytics;
  return (
    <main className={cx(page, "grid max-w-248 grid-cols-1 content-start gap-8 transition-opacity aria-busy:opacity-60")} aria-busy={data?.period !== period}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1>Analytics</h1>
        <fieldset className="flex rounded border border-muted max-sm:w-full"><legend className="sr-only">Period</legend>{PERIODS.map(([id, name]) => (
          <label key={id} className="relative grid min-h-11 place-items-center border-line px-3 text-sm text-muted not-first-of-type:border-l has-checked:bg-panel has-checked:font-semibold has-checked:text-ink has-focus-visible:outline-2 has-focus-visible:outline-accent max-sm:flex-1 max-sm:px-1"><input type="radio" className="absolute inset-0 size-full cursor-pointer opacity-0" name="period" checked={period === id} onChange={() => setPeriod(id)} />{name}</label>
        ))}</fieldset>
      </div>
      {a && (a.sports.length === 0 && a.readings.length === 0
        ? <p className="py-8 text-muted">{data.period === "all" ? "Nothing logged yet." : "Nothing logged in this period."}</p>
        : <Content a={a} overview={overview} />)}
    </main>
  );
}

function Content({ a, overview }: { a: Analytics; overview: Overview }) {
  const x = useMemo(() => dateAxis(a), [a]);
  const days = (Date.parse(a.to) - Date.parse(a.from)) / DAY + 1;
  return (
    <>
      <section className={section}>
        <p className={hint}>{shortDay(a.from, true)} to {shortDay(a.to, true)}{a.before && `, compared with the ${days} days before`}. Load lifted is load × reps, warm-ups included.
          {a.unknownLoads > 0 && ` ${a.unknownLoads} ${a.unknownLoads === 1 ? "set of a bodyweight exercise is" : "sets of bodyweight exercises are"} left out, since your body weight was not known. Add it under Readings in Logs.`}</p>
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-4">{SUMS.map(({ id, name, unit, show }) => (
          <div key={id}><dt className="text-xs text-muted">{name}</dt><dd className="text-[1.75rem] leading-9 font-medium">{show(a.totals[id])} <small>{unit}</small></dd>{a.before && <dd><small>{show(a.before[id])} before</small></dd>}</div>
        ))}</dl>
      </section>
      {a.sports.length > 0 && <PerBucket a={a} />}
      {a.exercises.some((e) => e.metrics.length) && <Exercises a={a} overview={overview} x={x} />}
      {a.paces.filter((p) => p.points.length > 1).map(({ sport, points }) => <Pace key={sport} sport={sport} points={points} to={a.to} />)}
      {a.readings.map((r) => <Reading key={r.dimension} {...r} overview={overview} x={x} />)}
      {a.bodyParts.length > 0 && <BodyParts parts={a.bodyParts} />}
    </>
  );
}

type DateAxis = { kind: "date"; domain: [Date, Date]; ticks?: "monday" | "month" };
/** Weeks start on Monday here, and on Sunday in Plot. */
function dateAxis({ from, to }: Analytics): DateAxis {
  const days = (Date.parse(to) - Date.parse(from)) / DAY;
  return { kind: "date", domain: [new Date(from), new Date(Date.parse(to) + DAY)], ...(days < 100 && { ticks: days < 45 ? "monday" : "month" }) };
}

function Reading({ dimension, points, overview, x }: Analytics["readings"][number] & { overview: Overview; x: DateAxis }) {
  const name = dimensionName(dimension);
  const shown = useMemo(() => points.map((p): Point => ({ x: new Date(p.at), y: p.value, mean: p.mean, label: shortDay(p.at, true) })), [points]);
  const y = useMemo(() => displayOf(dimension, undefined, overview.dimensions, 0), [dimension, overview]);
  return <section className={section}><Chart title={<h2>{name}</h2>} name={name} x={x} y={y} points={shown} note="Dots are readings. The line is the mean of the last 7 days." /></section>;
}

function PerBucket({ a }: { a: Analytics }) {
  const [id, setId] = useKept<Sum>("sum", "time");
  const sum = SUMS.find((s) => s.id === id)!;
  const rows = a.sports.filter((s) => s.total[id] > 0);
  const options = useMemo((): Plot.PlotOptions => {
    const name = (sport: string) => (sport ? sportName(sport) : "No sport");
    const shown = a.sports.filter((s) => s.total[id] > 0);
    const bars = shown.flatMap((s) => s.perBucket.map((sums, i) => ({ sport: name(s.sport), start: new Date(a.buckets[i]!), value: sums[id] })));
    const when = (d: Date) => (a.bucket === "week" ? `Week from ${shortDay(d.toISOString())}` : d.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" }));
    return {
      marginLeft: 136, marginRight: 56,
      x: { type: "utc", label: null, ticks: dateAxis(a).ticks }, y: { axis: null }, fy: { label: null, domain: shown.map((s) => name(s.sport)), axis: "left", padding: 0.25 },
      marks: [
        Plot.rectY(bars, { x: "start", interval: a.bucket === "week" ? "monday" : "month", y: "value", fy: "sport", fill: INK.data, insetLeft: 1, insetRight: 1, tip: TIP,
          title: (b: (typeof bars)[number]) => `${b.sport}\n${when(b.start)}\n${sum.show(b.value)} ${sum.unit}` }),
        Plot.ruleY([0], { stroke: INK.line }),
        Plot.text(shown, { fy: (s) => name(s.sport), text: (s) => sum.show(s.total[id]), frameAnchor: "right", textAnchor: "end", dx: 52, fill: INK.text, fontSize: 14 }),
      ],
    };
  }, [a, id, sum]);
  return (
    <section className={section}>
      <div className={heading}>
        <h2>Per {a.bucket}</h2>
        <select className="w-auto" aria-label="What to count" value={id} onChange={(e) => setId(e.target.value as Sum)}>{SUMS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
      </div>
      {rows.length === 0 ? <p className={hint}>None in this period.</p> : (
        <>
          <PlotView options={options} label={`${sum.name} per ${a.bucket}, by sport`} height={rows.length * 56 + 40} />
          <p className={hint}>Totals to the right{sum.unit && `, in ${sum.unit}`}. All rows have the same scale.</p>
        </>
      )}
      <Numbers head={[a.bucket === "week" ? "Week from" : "Month", ...rows.map((s) => (s.sport ? sportName(s.sport) : "No sport"))]}
        rows={a.buckets.map((b, i) => [b, ...rows.map((s) => sum.show(s.perBucket[i]![id]))]).reverse()} />
    </section>
  );
}

function metricName({ kind, field, only }: Metric): string {
  if (kind === "one_rep_max") return "Estimated one-rep max";
  if (kind === "load_lifted") return "Load lifted";
  if (kind === "pace") return "Average pace";
  if (kind === "level") return `Hardest ${words(field)}${only ? `, ${words(only)}` : ""}`;
  return `${kind === "best" ? "Highest" : "Total"} ${words(field)}`;
}
const METRIC_NOTES: Partial<Record<Metric["kind"], string>> = {
  one_rep_max: "From the best set of each session: load × (1 + reps ÷ 30). Sets of more than 12 reps are left out.",
  load_lifted: "Load × reps, all sets added up.",
  level: "Only grades on the exercise's own scale.",
};

function Exercises({ a, overview, x }: { a: Analytics; overview: Overview; x: DateAxis }) {
  const [name, setName] = useKept("exercise", "");
  const [metricId, setMetricId] = useKept("metric", "");
  const exercises = a.exercises.filter((e) => e.metrics.length);
  const exercise = exercises.find((e) => e.exercise === name) ?? exercises[0]!;
  const [pack, id] = exercise.exercise.split("/") as [string, string];
  const { bodyweight, family } = overview.latest.find((p) => p.pack === pack)?.exercises?.[id] ?? {};
  const pace = paceIn((family ?? exercise.exercise).split("/")[0]!);
  const metric = exercise.metrics.find((m) => m.id === metricId) ?? exercise.metrics[0]!;
  const y = useMemo(() => {
    const most = Math.max(...metric.points.map((p) => p.value));
    const display = metric.levels ? levelDisplay(metric.levels) : displayOf(metric.dimension, metric.showAs, overview.dimensions, most);
    return metric.kind === "pace" ? { ...display, unit: pace.unit } : display;
  }, [metric, overview, pace.unit]);
  const points = useMemo(() => metric.points.map((p): Point => ({ x: new Date(p.date), y: metric.kind === "pace" ? p.value * pace.share : p.value, label: shortDay(p.date, true), session: p.session })), [metric, pace.share]);
  return (
    <section className={section}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Labelled label="Exercise"><select value={exercise.exercise} onChange={(e) => setName(e.target.value)}>
          {exercises.map((e) => <option key={e.exercise} value={e.exercise}>{title(e.exercise)} ({e.sessions})</option>)}
        </select></Labelled>
        <Labelled label="Show"><select value={metric.id} onChange={(e) => setMetricId(e.target.value)}>
          {exercise.metrics.map((m) => <option key={m.id} value={m.id}>{metricName(m)}</option>)}
        </select></Labelled>
      </div>
      <Chart key={`${exercise.exercise} ${metric.id}`} title={<h2>{title(exercise.exercise)}</h2>} name={`${title(exercise.exercise)}, ${metricName(metric)}`}
        note={`${metric.kind === "pace" ? `${pace.name}. Faster is higher.` : METRIC_NOTES[metric.kind] ?? "Per session."}${metric.field === "load" && bodyweight ? ` The load is ${bodyweight * 100}% of your body weight, plus what you added.` : ""} Warm-ups are not counted.`} x={x} y={y} line reversed={metric.kind === "pace"} points={points} />
    </section>
  );
}

const PULSE = { kind: "number", unit: "bpm" } as const;

function Pace({ sport, points, to }: { sport: string; points: Analytics["paces"][number]["points"]; to: string }) {
  const { share, unit } = paceIn(sport);
  const y = useMemo(() => ({ ...displayOf("time", undefined, {}, 0), unit }), [unit]);
  const shown = useMemo(() => points.map((p): Point => ({
    x: p.heartRate, y: p.pace * share, session: p.session, label: `${number(p.heartRate)} bpm, ${shortDay(p.date, true)}`, older: Date.parse(p.date) <= Date.parse(to) - 28 * DAY,
  })), [points, to, share]);
  const name = `Pace against heart rate, ${sport ? sportName(sport).toLowerCase() : "no sport"}`;
  return (
    <section className={section}>
      <Chart title={<h2>{name}</h2>} name={name} column="Session" reversed points={shown} y={y} x={PULSE}
        note={`Faster is higher.${shown.some((p) => p.older) ? " Filled dots are the last 4 weeks, open ones are older." : ""}`} />
    </section>
  );
}

function BodyParts({ parts }: { parts: Analytics["bodyParts"] }) {
  const options = useMemo((): Plot.PlotOptions => ({
    marginLeft: 136, marginRight: 64,
    x: { axis: null }, y: { label: null, domain: parts.map((p) => title(p.part)), tickSize: 0 },
    color: { domain: ["Main", "Also trained"], range: [INK.data, INK.light], legend: true },
    marks: [
      Plot.barX(parts.flatMap((p) => [{ part: title(p.part), sets: p.primary, as: "Main" }, { part: title(p.part), sets: p.secondary, as: "Also trained" }]), { x: "sets", y: "part", fill: "as", insetTop: 3, insetBottom: 3 }),
      Plot.text(parts, { y: (p) => title(p.part), text: (p) => `${p.primary} + ${p.secondary}`, frameAnchor: "right", textAnchor: "end", dx: 60, fill: INK.text }),
    ],
  }), [parts]);
  return (
    <section className={section}>
      <h2>Sets by body part</h2>
      <PlotView options={options} label="Sets by body part" height={parts.length * 26 + 50} />
      <p className={hint}>Sets without warm-ups, by what the exercise packs say each exercise trains.</p>
    </section>
  );
}
