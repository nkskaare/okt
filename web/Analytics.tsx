import { useEffect, useMemo, useState } from "react";
import * as Plot from "@observablehq/plot";
import { Plus, SlidersHorizontal, X } from "lucide-react";
import type { Analytics, Metric, Sum } from "../src/core/analytics.ts";
import { shareOf } from "../src/core/load.ts";
import type { Focus, Panel, Period, View } from "../src/core/views.ts";
import { api, type Overview } from "./api.ts";
import { Body, UsualBody } from "./Body.tsx";
import { Chart, INK, Numbers, PlotView, TIP, type Point } from "./Chart.tsx";
import { Labelled } from "./Editor.tsx";
import { IconButton } from "./IconButton.tsx";
import { useKept } from "./kept.ts";
import type { Run } from "./Logs.tsx";
import { displayOf, hours, levelDisplay, number, shortDay, paceIn } from "./scale.ts";
import { dimensionName, title, words } from "./show.ts";
import { sportName } from "./sports.ts";
import { cx, heading, hint, page, primary, section } from "./ui.ts";
import { ViewEditor } from "./ViewEditor.tsx";
import { defaultViews, newId, sportsBy, viewOf } from "./views.ts";

const PERIODS: [Period, string][] = [["4w", "4 weeks"], ["13w", "3 months"], ["1y", "1 year"], ["all", "All"]];
const SUMS: { id: Sum; name: string; unit: string; show(value: number): string }[] = [
  { id: "sessions", name: "Sessions", unit: "", show: number },
  { id: "time", name: "Time", unit: "h:min", show: hours },
  { id: "distance", name: "Distance", unit: "km", show: (v) => number(v / 1000) },
  { id: "load", name: "Load lifted", unit: "kg", show: (v) => number(Math.round(v)) },
  { id: "hard", name: "Hard sets", unit: "", show: (v) => number(Math.round(v * 10) / 10) },
];
const DAY = 86_400_000;

type PanelOf<K extends Panel["kind"]> = Extract<Panel, { kind: K }>;

const SEGMENT = "relative grid min-h-11 place-items-center border-line px-3 text-sm text-muted not-first-of-type:border-l has-checked:bg-panel has-checked:font-semibold has-checked:text-ink has-focus-visible:outline-2 has-focus-visible:outline-accent max-sm:flex-1 max-sm:px-1";
const VIEW_TAB = "relative flex min-h-11 shrink-0 items-center border-b-2 border-transparent px-3 text-muted has-checked:border-accent has-checked:font-semibold has-checked:text-ink has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-accent";
const COVER = "absolute inset-0 size-full cursor-pointer opacity-0";

export function AnalyticsPage({ overview, logged, run, onViews }: { overview: Overview; logged: string[]; run: Run; onViews(views: View[]): void }) {
  const views = overview.views ?? defaultViews(logged);
  const [viewId, setViewId] = useKept("view", "");
  /** The view being changed, or a new one that is not in the list yet. */
  const [editing, setEditing] = useState<View | null>(null);
  const view = views.find((v) => v.id === viewId) ?? views[0]!;
  const { period } = view;
  const [data, setData] = useState<{ asked: string; view: string; focus: Focus | null; analytics: Analytics } | null>(null);
  /** What is looked at closer, in every chart at once. */
  const [focus, setFocus] = useState<Focus | null>(null);
  const asked = JSON.stringify([view.sports, period, view.bucket, focus]);
  useEffect(() => {
    let wanted = true;
    void run("Loading", async () => {
      const analytics = await api.analytics(view, focus);
      if (wanted) setData({ asked, view: view.id, focus, analytics });
    });
    return () => void (wanted = false);
  }, [run, asked, view.id]);

  const change = (next: View) => onViews(views.map((v) => (v.id === next.id ? next : v)));
  const save = (next: View) => {
    if (views.some((v) => v.id === next.id)) change(next);
    else onViews([...views, next]);
    setViewId(next.id);
    setEditing(null);
  };
  const at = views.findIndex((v) => v.id === editing?.id);
  // While loading, the last numbers stay, but never those of another view.
  const a = data?.view === view.id ? data.analytics : undefined;
  return (<>
    <main className={cx(page, !!focus && "pb-32", "grid max-w-248 grid-cols-1 content-start gap-8 transition-opacity aria-busy:opacity-60")} aria-busy={data?.asked !== asked}>
      <div className="grid min-w-0 grid-cols-1 gap-4">
        <h1>Analytics</h1>
        <div className="flex items-center border-b border-line">
          <fieldset className="flex min-w-0 flex-1 overflow-x-auto"><legend className="sr-only">View</legend>{views.map((v) => (
            <label key={v.id} className={VIEW_TAB}><input type="radio" className={COVER} name="view" checked={v.id === view.id} onChange={() => { setViewId(v.id); setEditing(null); if (focus) setFocus({ part: focus.part }); }} />{v.name}</label>
          ))}</fieldset>
          <IconButton icon={Plus} label="New view" disabled={views.length >= 50} onClick={() => setEditing({ ...viewOf(), id: newId(), name: "" })} />
          <IconButton icon={SlidersHorizontal} size={20} label="Change this view" aria-pressed={editing?.id === view.id} onClick={() => setEditing(editing ? null : view)} />
        </div>
        {!editing && <PeriodPicker key={view.id} period={period} onPeriod={(p) => change({ ...view, period: p })} />}
      </div>
      {editing ? (
        <ViewEditor key={editing.id} view={editing} sports={sportsBy(logged)} onSave={save} onCancel={() => setEditing(null)}
          {...(at >= 0 && views.length > 1 && {
            onDelete: () => { onViews(views.filter((v) => v.id !== editing.id)); setEditing(null); },
            onMove: (by: 1 | -1) => views[at + by] && onViews(views.with(at, views[at + by]!).with(at + by, views[at]!)),
          })} />
      ) : !a ? <p role="status" className="text-muted">Loading…</p>
        : a.sports.length === 0 && !data?.focus && !(a.readings.length && view.panels.some((p) => p.kind === "readings"))
          ? <p className="py-8 text-muted">{period === "all" ? "Nothing logged yet." : "Nothing logged in this period."}</p>
          : <Content a={a} view={view} overview={overview} shown={data!.focus} focus={focus} onFocus={setFocus} onPanel={(next) => change({ ...view, panels: view.panels.map((p) => (p.id === next.id ? next : p)) })} />}
    </main>
    {focus && !editing && <Focused focus={focus} onFocus={setFocus} />}
  </>);
}

const CRUMB = "border-transparent bg-transparent px-2 text-sm text-accent";
/** Where you are, and the way back. At the bottom, so that nothing moves when it comes and goes. */
function Focused({ focus: { part, exercise }, onFocus }: { focus: Focus; onFocus(focus: Focus | null): void }) {
  return (
    <nav aria-label="Selected" className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto flex max-w-248 items-center gap-1 px-2 py-1 text-sm">
        <button className={CRUMB} onClick={() => onFocus(null)}>Everything</button>
        <span aria-hidden="true">›</span>
        {exercise ? <button className={CRUMB} onClick={() => onFocus({ part })}>{title(part)}</button> : <strong className="px-2" aria-current="true">{title(part)}</strong>}
        {exercise && <><span aria-hidden="true">›</span><strong className="min-w-0 truncate px-2" aria-current="true">{title(exercise)}</strong></>}
        <span className="ml-auto"><IconButton icon={X} size={18} label="Show everything" onClick={() => onFocus(null)} /></span>
      </div>
    </nav>
  );
}

function PeriodPicker({ period, onPeriod }: { period: View["period"]; onPeriod(period: View["period"]): void }) {
  const range = typeof period === "string" ? null : period;
  const [from, setFrom] = useState(range?.from ?? "");
  const [to, setTo] = useState(range?.to ?? "");
  const [open, setOpen] = useState(range !== null);
  const today = new Date().toLocaleDateString("sv");
  const wrong = !!from && !!to && from > to;
  const changed = from !== (range?.from ?? "") || to !== (range?.to ?? "");
  return (
    <div className="flex flex-wrap items-end gap-3">
      <fieldset className="flex rounded border border-muted max-sm:w-full"><legend className="sr-only">Period</legend>{PERIODS.map(([id, name]) => (
        <label key={id} className={SEGMENT}><input type="radio" className={COVER} name="period" checked={!open && period === id} onChange={() => { setOpen(false); onPeriod(id); }} />{name}</label>
      ))}<label className={SEGMENT}><input type="radio" className={COVER} name="period" checked={open} onChange={() => setOpen(true)} />Dates</label></fieldset>
      {open && (
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); onPeriod({ from, ...(to && { to }) }); }}>
          <Labelled label="From"><input type="date" required max={today} value={from} onChange={(e) => setFrom(e.target.value)} /></Labelled>
          <Labelled label="To, or empty for today"><input type="date" max={today} value={to} aria-invalid={wrong} onChange={(e) => setTo(e.target.value)} /></Labelled>
          <button className={changed && !wrong ? primary : undefined} disabled={!from || wrong || !changed}>Show</button>
        </form>
      )}
    </div>
  );
}

/** `focus` is what is chosen, and `shown` what the numbers are about. They differ while new ones are on their way. */
function Content({ a, view, overview, shown, focus, onFocus, onPanel }: { a: Analytics; view: View; overview: Overview; shown: Focus | null; focus: Focus | null; onFocus(focus: Focus | null): void; onPanel(panel: Panel): void }) {
  const x = useMemo(() => dateAxis(a), [a]);
  if (!view.panels.length) return <p className="text-muted">This view is empty. Choose what to show with the button beside the tabs.</p>;
  const focused = shown?.exercise ?? a.exercises.find((e) => e.metrics.length)?.exercise;
  return view.panels.map((panel) => {
    switch (panel.kind) {
      case "totals": return <Totals key={panel.id} a={a} focus={shown} />;
      case "over_time": return a.sports.length > 0 && <PerBucket key={panel.id} a={a} focus={shown} panel={panel} onPanel={onPanel} />;
      case "body": return (shown || a.sports.length > 0) && <Body key={panel.id} a={a} focus={focus} onFocus={onFocus} panel={panel} onPanel={onPanel} />;
      // Says nothing about a sport such as running.
      case "usual": return (a.hardSets.sets > 0 || a.usual.parts.length > 0) && <UsualBody key={panel.id} usual={a.usual} focus={focus} onFocus={onFocus} to={a.to} />;
      // One is enough with a focus, since they would all show the same.
      case "exercise": if (shown) return panel === view.panels.find((p) => p.kind === "exercise") && focused && (
        <Exercises key={panel.id} a={a} panel={{ ...panel, exercise: focused }} overview={overview} x={x} onPanel={({ exercise, metric }) => {
          if (exercise !== focused) onFocus({ part: shown.part, ...(exercise && { exercise }) });
          else onPanel({ ...panel, ...(metric && { metric }) });
        }} />
      );
        return (panel.exercise || a.exercises.some((e) => e.metrics.length)) && <Exercises key={panel.id} a={a} panel={panel} onPanel={onPanel} overview={overview} x={x} />;
      case "pace": return a.paces.filter((p) => p.points.length > 1).map(({ sport, points }) => <Pace key={`${panel.id} ${sport}`} sport={sport} points={points} to={a.to} />);
      case "readings": return a.readings.map((r) => <Reading key={`${panel.id} ${r.dimension}`} {...r} overview={overview} x={x} />);
    }
  });
}

function Totals({ a, focus }: { a: Analytics; focus: Focus | null }) {
  const days = (Date.parse(a.to) - Date.parse(a.from)) / DAY + 1;
  // A runner has no use for "0 kg lifted".
  const shown = SUMS.filter(({ id }) => id === "sessions" || a.totals[id] || a.before?.[id]);
  return (
    <section className={section}>
      <p className={hint}>{shortDay(a.from, true)} to {shortDay(a.to, true)}{a.before && `, compared with the ${days} days before`}.{focus && ` Only ${focus.exercise ? words(focus.exercise) : `exercises that train ${words(focus.part)}`}. Hard sets are what ${focus.exercise ? "it" : "they"} gave ${words(focus.part)}, and time is left out for sessions with other exercises too.`}{shown.some((s) => s.id === "load") && " Load lifted is load × reps, warm-ups included."}
        {a.unknownLoads > 0 && ` ${a.unknownLoads} ${a.unknownLoads === 1 ? "set of a bodyweight exercise is" : "sets of bodyweight exercises are"} left out of the load, since your body weight was not known. Add it under Readings in Logs.`}</p>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-4">{shown.map(({ id, name, unit, show }) => (
        <div key={id}><dt className="text-xs text-muted">{name}</dt><dd className="text-[1.75rem] leading-9 font-medium">{show(a.totals[id])} <small>{unit}</small></dd>{a.before && <dd><small>{show(a.before[id])} before</small></dd>}</div>
      ))}</dl>
    </section>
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

function PerBucket({ a, focus, panel, onPanel }: { a: Analytics; focus: Focus | null; panel: PanelOf<"over_time">; onPanel(panel: Panel): void }) {
  const usual = a.totals.time ? "time" : "sessions";
  // What was chosen for everything may be nothing for one body part.
  const id = focus ? (panel.sum && a.totals[panel.sum] ? panel.sum : a.totals.hard ? "hard" : usual) : panel.sum ?? usual;
  const together = !!panel.together && a.sports.length > 1;
  const sum = SUMS.find((s) => s.id === id)!;
  const rows = useMemo(() => {
    if (!together) return a.sports.filter((s) => s.total[id] > 0).map((s) => ({ name: s.sport ? sportName(s.sport) : "No sport", total: s.total[id], values: s.perBucket.map((sums) => sums[id]) }));
    return a.totals[id] > 0 ? [{ name: "Together", total: a.totals[id], values: a.buckets.map((_, i) => a.sports.reduce((n, s) => n + s.perBucket[i]![id], 0)) }] : [];
  }, [a, id, together]);
  const options = useMemo((): Plot.PlotOptions => {
    const bars = rows.flatMap((r) => r.values.map((value, i) => ({ name: r.name, start: new Date(a.buckets[i]!), value })));
    const when = (d: Date) => (a.bucket === "week" ? `Week from ${shortDay(d.toISOString())}` : d.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" }));
    return {
      marginLeft: 136, marginRight: 56,
      x: { type: "utc", label: null, ticks: dateAxis(a).ticks }, y: { axis: null }, fy: { label: null, domain: rows.map((r) => r.name), axis: "left", padding: 0.25 },
      marks: [
        Plot.rectY(bars, { x: "start", interval: a.bucket === "week" ? "monday" : "month", y: "value", fy: "name", fill: INK.data, insetLeft: 1, insetRight: 1, tip: TIP,
          title: (b: (typeof bars)[number]) => `${b.name}\n${when(b.start)}\n${sum.show(b.value)} ${sum.unit}` }),
        Plot.ruleY([0], { stroke: INK.line }),
        Plot.text(rows, { fy: "name", text: (r) => sum.show(r.total), frameAnchor: "right", textAnchor: "end", dx: 52, fill: INK.text, fontSize: 14 }),
      ],
    };
  }, [a, rows, sum]);
  return (
    <section className={section}>
      <div className={cx(heading, "flex-wrap gap-y-2")}>
        <h2>{focus && `${title(focus.exercise ?? focus.part)} `}{focus ? "per" : "Per"} {a.bucket}</h2>
        <div className="flex flex-wrap gap-2">
          <select className="w-auto" aria-label="What to count" value={id} onChange={(e) => onPanel({ ...panel, sum: e.target.value as Sum })}>{SUMS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          {a.sports.length > 1 && <select className="w-auto" aria-label="How to divide it" value={together ? "together" : "sport"} onChange={(e) => onPanel({ ...panel, together: e.target.value === "together" })}><option value="sport">By sport</option><option value="together">Together</option></select>}
        </div>
      </div>
      {rows.length === 0 ? <p className={hint}>None in this period.</p> : (
        <>
          <PlotView options={options} label={`${sum.name} per ${a.bucket}${together ? "" : ", by sport"}`} height={rows.length === 1 ? 140 : rows.length * 56 + 40} />
          <p className={hint}>{rows.length === 1 ? "Total" : "Totals"} to the right{sum.unit && `, in ${sum.unit}`}.{rows.length > 1 && " All rows have the same scale."}</p>
        </>
      )}
      <Numbers head={[a.bucket === "week" ? "Week from" : "Month", ...rows.map((r) => r.name)]}
        rows={a.buckets.map((b, i) => [b, ...rows.map((r) => sum.show(r.values[i]!))]).reverse()} />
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

type Followed = Analytics["exercises"][number];

function Exercises({ a, panel, onPanel, overview, x }: { a: Analytics; panel: PanelOf<"exercise">; onPanel(panel: PanelOf<"exercise">): void; overview: Overview; x: DateAxis }) {
  const exercises = a.exercises.filter((e) => e.metrics.length);
  const name = panel.exercise ?? exercises[0]!.exercise;
  const exercise = exercises.find((e) => e.exercise === name);
  const metric = exercise?.metrics.find((m) => m.id === panel.metric) ?? exercise?.metrics[0];
  return (
    <section className={section}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Labelled label="Exercise"><select value={name} onChange={(e) => onPanel({ ...panel, exercise: e.target.value })}>
          {!exercise && <option value={name}>{title(name)} (0)</option>}
          {exercises.map((e) => <option key={e.exercise} value={e.exercise}>{title(e.exercise)} ({e.sessions})</option>)}
        </select></Labelled>
        {exercise && metric && <Labelled label="Show"><select value={metric.id} onChange={(e) => onPanel({ ...panel, exercise: name, metric: e.target.value })}>
          {exercise.metrics.map((m) => <option key={m.id} value={m.id}>{metricName(m)}</option>)}
        </select></Labelled>}
      </div>
      {exercise && metric ? <Progress exercise={exercise} metric={metric} overview={overview} x={x} />
        : <><h2>{title(name)}</h2><p className={hint}>None in this period.</p></>}
    </section>
  );
}

function Progress({ exercise, metric, overview, x }: { exercise: Followed; metric: Metric; overview: Overview; x: DateAxis }) {
  const [pack, id] = exercise.exercise.split("/") as [string, string];
  const definition = overview.latest.find((p) => p.pack === pack)?.exercises?.[id];
  const share = shareOf(exercise.exercise);
  const pace = paceIn((definition?.family ?? exercise.exercise).split("/")[0]!);
  const y = useMemo(() => {
    const most = Math.max(...metric.points.map((p) => p.value));
    const display = metric.levels ? levelDisplay(metric.levels) : displayOf(metric.dimension, metric.showAs, overview.dimensions, most);
    return metric.kind === "pace" ? { ...display, unit: pace.unit } : display;
  }, [metric, overview, pace.unit]);
  const points = useMemo(() => metric.points.map((p): Point => ({ x: new Date(p.date), y: metric.kind === "pace" ? p.value * pace.share : p.value, label: shortDay(p.date, true), session: p.session })), [metric, pace.share]);
  return (
    <Chart key={`${exercise.exercise} ${metric.id}`} title={<h2>{title(exercise.exercise)}</h2>} name={`${title(exercise.exercise)}, ${metricName(metric)}`}
      note={`${metric.kind === "pace" ? `${pace.name}. Faster is higher.` : METRIC_NOTES[metric.kind] ?? "Per session."}${metric.field === "load" && share ? ` The load is ${share * 100}% of your body weight, plus what you added.` : ""} Warm-ups are not counted.`} x={x} y={y} line reversed={metric.kind === "pace"} points={points} />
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
