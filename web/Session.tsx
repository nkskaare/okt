import { useEffect, useMemo, useState } from "react";
import { flatEntries, restAfter, sinceLast } from "../src/core/sets.ts";
import { valueAt, type Curve } from "../src/core/analytics.ts";
import type { Definitions } from "../src/core/definitions.ts";
import type { Session, StoredSession } from "../src/core/types.ts";
import { api, type Overview } from "./api.ts";
import { Chart, Table, type Point } from "./Chart.tsx";
import { SessionCard, type Run } from "./Logs.tsx";
import { clock, displayOf } from "./scale.ts";
import { title } from "./show.ts";
import { cx, hint, page, section } from "./ui.ts";

export function SessionPage({ id, overview, definitionsOf, busy, run, onEdit }: {
  id: string; overview: Overview; definitionsOf(logId?: string): Definitions; busy: string; run: Run; onEdit(stored: StoredSession): void;
}) {
  const [found, setFound] = useState<Awaited<ReturnType<typeof api.session>> | null>(null);
  useEffect(() => void run("Loading", async () => setFound(await api.session(id))), [run, id]);
  const finished = useMemo(() => (found ? finishedSets(found.stored.session) : []), [found]);
  if (!found) return <main className={page} />;
  const { stored, curves, yaml } = found;
  const rested = finished.some((s) => s.rest !== undefined);
  const pulse = curves.find((c) => c.series.heart_rate);
  return (
    <main className={cx(page, "grid max-w-248 grid-cols-1 gap-8 [&>article]:border-0 [&>article]:p-0")}>
      <SessionCard stored={stored} definitions={definitionsOf(stored.logId)} overview={overview} busy={!!busy} onEdit={() => onEdit(stored)}
        onDelete={() => confirm("Delete this session? This cannot be undone.") && void run("Deleting", async () => { await api.remove(stored.id, stored.revision); location.hash = "#logs"; })} />
      {curves.flatMap((curve) => Object.keys(curve.series).map((dimension) => <Recorded key={`${curve.id} ${dimension}`} {...{ curve, dimension, overview, finished }} />))}
      {finished.length > 0 && (
        <section className={section}>
          <h2>When each set was finished</h2>
          <div className="overflow-x-auto"><Table head={["Set", "Finished", "Since last", ...(rested ? ["Rest after"] : []), ...(pulse ? ["Pulse, bpm"] : [])]} rows={finished.map(({ name, end, since, rest }) =>
            [name, end.slice(11, 19), since === undefined ? "–" : clock(since), ...(rested ? [rest === undefined ? "–" : clock(rest)] : []), ...(pulse ? [valueAt(pulse, "heart_rate", end) ?? "–"] : [])])} /></div>
        </section>
      )}
      <section className={section}>
        <details>
          <summary>As it is stored</summary>
          <pre className="my-2 overflow-x-auto font-mono text-sm">{yaml}</pre>
          <p className={hint}>Revision {stored.revision}.</p>
        </details>
      </section>
    </main>
  );
}

interface Finished { name: string; end: string; since: number | undefined; rest: number | undefined }
const finishedSets = (session: Session): Finished[] => flatEntries(session.entries)
  .flatMap(({ exercise, sets }) => sets.flatMap(({ end }, i) => (typeof end === "string" ? { name: `${title(exercise)} ${i + 1}`, end, since: sinceLast(sets, i), rest: restAfter(sets, i) } : [])))
  .sort((a, b) => Date.parse(a.end) - Date.parse(b.end));

const SECONDS = { kind: "seconds" } as const;
function Recorded({ curve, dimension, overview, finished }: { curve: Curve; dimension: string; overview: Overview; finished: Finished[] }) {
  const y = useMemo(() => displayOf(dimension, undefined, overview.dimensions, 0), [dimension, overview]);
  const points = useMemo(() => curve.series[dimension]!.map((y, i): Point => ({ x: curve.times[i]!, y, label: `at ${clock(curve.times[i]!)}` })), [curve, dimension]);
  const marks = useMemo(() => finished.map(({ end }) => (Date.parse(end) - Date.parse(curve.start)) / 1000).filter((t) => t >= 0 && t <= curve.times.at(-1)!), [finished, curve]);
  const note = [curve.step > 1 && `Averages of ${clock(curve.step)} (min:s).`, marks.length > 0 && "The lines show when each set was finished."].filter(Boolean).join(" ");
  return (
    <section className={section}>
      <Chart title={<h2>{title(dimension)}</h2>} name={title(dimension)} line dots={false} x={SECONDS} y={y} points={points} marks={marks} note={note} />
    </section>
  );
}
