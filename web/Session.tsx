import { useEffect, useState } from "react";
import type { Definitions } from "../src/core/definitions.ts";
import type { StoredSession } from "../src/core/types.ts";
import { api, type Overview } from "./api.ts";
import { Chart } from "./Chart.tsx";
import { SessionCard, type Run } from "./Logs.tsx";
import { clock, displayOf, timeTicks } from "./scale.ts";
import { title } from "./show.ts";

export function SessionPage({ id, overview, definitionsOf, busy, run, onEdit }: {
  id: string; overview: Overview; definitionsOf(logId?: string): Definitions; busy: string; run: Run; onEdit(stored: StoredSession): void;
}) {
  const [found, setFound] = useState<Awaited<ReturnType<typeof api.session>> | null>(null);
  useEffect(() => void run("Loading", async () => setFound(await api.session(id))), [run, id]);
  if (!found) return <main />;
  const { stored, curves, yaml } = found;
  return (
    <main className="analytics">
      <SessionCard stored={stored} definitions={definitionsOf(stored.logId)} overview={overview} busy={!!busy} onEdit={() => onEdit(stored)}
        onDelete={() => confirm("Delete this session? This cannot be undone.") && void run("Deleting", async () => { await api.remove(stored.id, stored.revision); location.hash = "#logs"; })} />
      {curves.flatMap((curve) => Object.entries(curve.series).map(([dimension, values]) => {
        const last = Math.max(curve.times.at(-1) ?? 0, 1);
        return (
          <section key={`${curve.id} ${dimension}`}>
            <Chart title={<h2>{title(dimension)}</h2>} line dots={false} y={displayOf(dimension, undefined, overview.dimensions, 0)}
              x={{ from: 0, to: last, ticks: (count) => timeTicks(0, last, count).map((at) => ({ at, text: clock(at) })) }}
              points={values.map((y, i) => ({ x: curve.times[i]!, y, label: `at ${clock(curve.times[i]!)}` }))}
              {...(curve.step > 1 && { note: `Averages of ${clock(curve.step)} (min:s).` })} />
          </section>
        );
      }))}
      <section>
        <details>
          <summary>As it is stored</summary>
          <pre className="code">{yaml}</pre>
          <p className="hint">Revision {stored.revision}.</p>
        </details>
      </section>
    </main>
  );
}
