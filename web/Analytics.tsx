import { useEffect, useState } from "react";
import type { Analytics, Metric, Period, Sum } from "../src/core/analytics.ts";
import { api, type Overview } from "./api.ts";
import { Bars, Chart, type Point } from "./Chart.tsx";
import { useKept } from "./kept.ts";
import type { Run } from "./Logs.tsx";
import { displayOf, hours, levelDisplay, niceTicks, number, shortDay } from "./scale.ts";
import { title, words } from "./show.ts";
import { sportName } from "./sports.ts";

const PERIODS: [Period, string][] = [["4w", "4 weeks"], ["13w", "13 weeks"], ["1y", "1 year"], ["all", "All"]];
const SUMS: { id: Sum; name: string; unit: string; show(value: number): string }[] = [
  { id: "sessions", name: "Sessions", unit: "", show: number },
  { id: "time", name: "Time", unit: "h:min", show: hours },
  { id: "distance", name: "Distance", unit: "km", show: (v) => number(v / 1000) },
  { id: "load", name: "Load lifted", unit: "kg", show: (v) => number(Math.round(v)) },
];
const dayNumber = (date: string) => Date.parse(date.length > 10 ? date : `${date}T12:00:00`) / 86_400_000;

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
    <main className="analytics" aria-busy={data?.period !== period}>
      <div className="heading">
        <h1>Analytics</h1>
        <fieldset className="periods"><legend>Period</legend>{PERIODS.map(([id, name]) => (
          <label key={id}><input type="radio" name="period" checked={period === id} onChange={() => setPeriod(id)} />{name}</label>
        ))}</fieldset>
      </div>
      {a && (a.sports.length === 0 && a.readings.length === 0
        ? <p className="empty">{data.period === "all" ? "Nothing logged yet." : "Nothing logged in this period."}</p>
        : <Content a={a} overview={overview} />)}
    </main>
  );
}

function Content({ a, overview }: { a: Analytics; overview: Overview }) {
  const x = timeAxis(a);
  const days = Math.round(dayNumber(a.to) - dayNumber(a.from)) + 1;
  return (
    <>
      <section>
        <p className="hint">{shortDay(a.from, true)} to {shortDay(a.to, true)}{a.before && `, compared with the ${days} days before`}. Load lifted is load × reps, warm-ups included.</p>
        <dl className="totals">{SUMS.map(({ id, name, unit, show }) => (
          <div key={id}><dt>{name}</dt><dd>{show(a.totals[id])} <small>{unit}</small></dd>{a.before && <dd><small>{show(a.before[id])} before</small></dd>}</div>
        ))}</dl>
      </section>
      {a.sports.length > 0 && <PerBucket a={a} />}
      {a.exercises.some((e) => e.metrics.length) && <Exercises a={a} overview={overview} x={x} />}
      {a.paces.filter((p) => p.points.length > 1).map(({ sport, points }) => <Pace key={sport} sport={sport} points={points} to={a.to} />)}
      {a.readings.map(({ dimension, points }) => (
        <section key={dimension}>
          <Chart title={<h2>{dimension === "mass" ? "Body weight" : title(dimension)}</h2>} x={x} line y={displayOf(dimension, undefined, overview.dimensions, 0)}
            note="Dots are readings. The line is the mean of the last 7 days."
            points={points.map((p) => ({ x: dayNumber(p.at), y: p.value, mean: p.mean, label: shortDay(p.at, true) }))} />
        </section>
      ))}
      {a.bodyParts.length > 0 && <BodyParts parts={a.bodyParts} />}
    </>
  );
}

function timeAxis(a: Analytics) {
  const year = a.from.slice(0, 4) !== a.to.slice(0, 4) && a.bucket === "month";
  const text = (date: string) => (a.bucket === "week" ? shortDay(date) : new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: "short", ...(year && { year: "2-digit" }) }));
  const inside = a.buckets.filter((b) => b >= a.from);
  return {
    from: dayNumber(a.from), to: Math.max(dayNumber(a.to), dayNumber(a.from) + 1),
    ticks: (count: number) => inside.filter((_, i) => i % Math.ceil(inside.length / count) === 0).map((date) => ({ at: dayNumber(date), text: text(date) })),
  };
}

function PerBucket({ a }: { a: Analytics }) {
  const [id, setId] = useKept<Sum>("sum", "time");
  const [active, setActive] = useState<number | null>(null);
  const sum = SUMS.find((s) => s.id === id)!;
  const rows = a.sports.filter((s) => s.total[id] > 0);
  const most = Math.max(...rows.flatMap((s) => s.perBucket.map((b) => b[id])));
  const start = active === null ? null : a.buckets[active]!;
  const when = start === null ? `${shortDay(a.from)} to ${shortDay(a.to)}` : a.bucket === "week" ? `Week from ${shortDay(start)}` : new Date(`${start}T12:00:00`).toLocaleDateString(undefined, { month: "long", year: "numeric" });
  return (
    <section>
      <div className="heading">
        <h2>Per {a.bucket}</h2>
        <select aria-label="What to count" value={id} onChange={(e) => setId(e.target.value as Sum)}>{SUMS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
      </div>
      {rows.length === 0 ? <p className="hint">None in this period.</p> : (
        <div className="sports">
          <small>{sum.unit}</small><small>{when}</small>
          {rows.map((s) => (
            <div key={s.sport} className="sport-row">
              <span>{s.sport ? sportName(s.sport) : "No sport"}</span>
              <Bars label={`${sportName(s.sport)}, ${sum.name.toLowerCase()} per ${a.bucket}`} values={s.perBucket.map((b) => b[id])} most={most} active={active} onActive={setActive} />
              <output>{sum.show(active === null ? s.total[id] : s.perBucket[active]![id])}</output>
            </div>
          ))}
        </div>
      )}
      <details>
        <summary>Table</summary>
        <div className="scroll"><table>
          <thead><tr><th>{a.bucket === "week" ? "Week from" : "Month"}</th>{rows.map((s) => <th key={s.sport}>{s.sport ? sportName(s.sport) : "No sport"}</th>)}</tr></thead>
          <tbody>{a.buckets.map((b, i) => <tr key={b}><td>{b}</td>{rows.map((s) => <td key={s.sport}>{sum.show(s.perBucket[i]![id])}</td>)}</tr>).reverse()}</tbody>
        </table></div>
      </details>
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
  pace: "Per kilometre. Faster is higher.",
  level: "Only grades on the exercise's own scale.",
};

function Exercises({ a, overview, x }: { a: Analytics; overview: Overview; x: ReturnType<typeof timeAxis> }) {
  const [name, setName] = useKept("exercise", "");
  const [metricId, setMetricId] = useKept("metric", "");
  const exercises = a.exercises.filter((e) => e.metrics.length);
  const exercise = exercises.find((e) => e.exercise === name) ?? exercises[0]!;
  const metric = exercise.metrics.find((m) => m.id === metricId) ?? exercise.metrics[0]!;
  const most = Math.max(...metric.points.map((p) => p.value));
  const y = metric.levels ? levelDisplay(metric.levels) : displayOf(metric.dimension, metric.showAs, overview.dimensions, most);
  return (
    <section>
      <div className="choices">
        <label className="field"><span>Exercise</span><select value={exercise.exercise} onChange={(e) => setName(e.target.value)}>
          {exercises.map((e) => <option key={e.exercise} value={e.exercise}>{title(e.exercise)} ({e.sessions})</option>)}
        </select></label>
        <label className="field"><span>Show</span><select value={metric.id} onChange={(e) => setMetricId(e.target.value)}>
          {exercise.metrics.map((m) => <option key={m.id} value={m.id}>{metricName(m)}</option>)}
        </select></label>
      </div>
      <Chart key={`${exercise.exercise} ${metric.id}`} title={<h2>{title(exercise.exercise)}</h2>} note={`${METRIC_NOTES[metric.kind] ?? "Per session."} Warm-ups are not counted.`}
        x={x} y={metric.kind === "pace" ? { ...y, unit: "/km" } : y} line reversed={metric.kind === "pace"}
        points={metric.points.map((p): Point => ({ x: dayNumber(p.date), y: p.value, label: shortDay(p.date, true), session: p.session }))} />
    </section>
  );
}

function Pace({ sport, points, to }: { sport: string; points: Analytics["paces"][number]["points"]; to: string }) {
  const rates = points.map((p) => p.heartRate);
  const [from, until] = [Math.min(...rates) - 3, Math.max(...rates) + 3];
  const recent = dayNumber(to) - 28;
  const bySport = points.map((p): Point => ({
    x: p.heartRate, y: p.pace, session: p.session, label: `${number(p.heartRate)} bpm, ${shortDay(p.date, true)}`, older: dayNumber(p.date) <= recent,
  }));
  return (
    <section>
      <Chart title={<h2>Pace against heart rate, {sport ? sportName(sport).toLowerCase() : "no sport"}</h2>} column="Session" reversed points={bySport}
        y={{ ...displayOf("time", undefined, {}, 0), unit: "/km" }}
        x={{ from, to: until, ticks: (count) => niceTicks(from, until, count).map((at) => ({ at, text: `${at} bpm` })) }}
        note={`Faster is higher.${bySport.some((p) => p.older) ? " Filled dots are the last 4 weeks, open ones are older." : ""}`} />
    </section>
  );
}

function BodyParts({ parts }: { parts: Analytics["bodyParts"] }) {
  const most = Math.max(...parts.map((p) => p.primary + p.secondary));
  return (
    <section>
      <h2>Sets by body part</h2>
      <p className="legend"><span className="key" /> Main <span className="key light" /> Also trained</p>
      <ul className="parts">{parts.map(({ part, primary, secondary }) => (
        <li key={part}>
          <span>{title(part)}</span>
          <span className="part-bar" aria-hidden="true">{primary > 0 && <span style={{ width: `${(primary / most) * 100}%` }} />}{secondary > 0 && <span className="light" style={{ width: `${(secondary / most) * 100}%` }} />}</span>
          <span className="part-count">{primary}<small> + {secondary}</small></span>
        </li>
      ))}</ul>
      <p className="hint">Sets without warm-ups, by what the exercise packs say each exercise trains.</p>
    </section>
  );
}
