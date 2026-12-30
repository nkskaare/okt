import { useEffect, useMemo, useState } from "react";
import type { Curve } from "../src/core/analytics.ts";
import type { Definitions } from "../src/core/definitions.ts";
import type { StoredSession } from "../src/core/types.ts";
import { api, type Overview } from "./api.ts";
import { Chart, type Point } from "./Chart.tsx";
import { SessionCard, type Run } from "./Logs.tsx";
import { clock, displayOf } from "./scale.ts";
import { title } from "./show.ts";
import { cx, hint, page, section } from "./ui.ts";

export function SessionPage({ id, overview, definitionsOf, busy, run, onEdit }: {
  id: string; overview: Overview; definitionsOf(logId?: string): Definitions; busy: string; run: Run; onEdit(stored: StoredSession): void;
}) {
  const [found, setFound] = useState<Awaited<ReturnType<typeof api.session>> | null>(null);
  useEffect(() => void run("Loading", async () => setFound(await api.session(id))), [run, id]);
  if (!found) return <main className={page} />;
  const { stored, curves, yaml } = found;
  return (
    <main className={cx(page, "grid max-w-248 grid-cols-1 gap-8 [&>article]:border-0 [&>article]:p-0")}>
      <SessionCard stored={stored} definitions={definitionsOf(stored.logId)} overview={overview} busy={!!busy} onEdit={() => onEdit(stored)}
        onDelete={() => confirm("Delete this session? This cannot be undone.") && void run("Deleting", async () => { await api.remove(stored.id, stored.revision); location.hash = "#logs"; })} />
      {curves.flatMap((curve) => Object.keys(curve.series).map((dimension) => <Recorded key={`${curve.id} ${dimension}`} {...{ curve, dimension, overview }} />))}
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

const SECONDS = { kind: "seconds" } as const;
function Recorded({ curve, dimension, overview }: { curve: Curve; dimension: string; overview: Overview }) {
  const y = useMemo(() => displayOf(dimension, undefined, overview.dimensions, 0), [dimension, overview]);
  const points = useMemo(() => curve.series[dimension]!.map((y, i): Point => ({ x: curve.times[i]!, y, label: `at ${clock(curve.times[i]!)}` })), [curve, dimension]);
  return (
    <section className={section}>
      <Chart title={<h2>{title(dimension)}</h2>} name={title(dimension)} line dots={false} x={SECONDS} y={y} points={points}
        {...(curve.step > 1 && { note: `Averages of ${clock(curve.step)} (min:s).` })} />
    </section>
  );
}
