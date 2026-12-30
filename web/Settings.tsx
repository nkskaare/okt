import { useRef, useState } from "react";
import { FileUp } from "lucide-react";
import type { Pack } from "../src/core/types.ts";
import { api, type Overview } from "./api.ts";
import { sportName } from "./sports.ts";
import { title, words } from "./show.ts";
import { ThemePicker } from "./ThemePicker.tsx";
import type { Run } from "./Logs.tsx";

interface Props {
  overview: Overview;
  busy: string;
  run: Run;
  reload(): Promise<void>;
}

export function Settings(props: Props) {
  const { overview, busy, run, reload } = props;
  return (
    <main className="settings-page">
      <h1>Settings</h1>
      <Packs {...props} />
      <OwnPack key={overview.ownPack} {...props} />
      <section>
        <h2>Names it remembers</h2>
        {overview.aliases.length === 0 && <p className="hint">None yet. When you explain what a name means, it is kept here.</p>}
        <ul className="names">{overview.aliases.map((a) => (
          <li key={a.name}><span>“{a.name}” means {words(a.exercise)}</span><button className="quiet" disabled={!!busy} onClick={() => void run("Deleting", async () => { await api.deleteAlias(a.name); await reload(); })}>Forget</button></li>
        ))}</ul>
      </section>
      <section>
        <h2>Theme</h2>
        <ThemePicker />
      </section>
      <section>
        <h2>This server</h2>
        <dl className="server">
          <div><dt>AI model</dt><dd>{overview.model ?? "None"}</dd></div>
          <div><dt>Speech to text</dt><dd>{overview.transcriber ?? "None, so use your keyboard's dictation"}</dd></div>
        </dl>
        <p className="hint">Chosen in the server's .env file. <a href="https://github.com/nkskaare/okt">Source code</a>, under the AGPL-3.0 licence.</p>
      </section>
    </main>
  );
}

const packName = (pack: string) => (pack === "my" ? "Your own" : pack === "core" ? "Strength" : sportName(pack));

function Packs(props: Props) {
  const { overview, busy, run, reload } = props;
  const shown = [...overview.latest]
    .sort((a, b) => packName(a.pack).localeCompare(packName(b.pack)));
  return (
    <section>
      <h2>Exercise packs</h2>
      <p className="hint">What new sessions can use, and what the AI knows. Earlier sessions keep the packs they were logged with.</p>
      <ul className="packs">{shown.map((pack) => <PackRow key={pack.pack} {...{ pack, overview, busy }} onUse={(on) => void run("Saving", async () => { await api.usePack(pack.pack, on); await reload(); })} />)}</ul>
      <AddPack {...props} />
    </section>
  );
}

function PackRow({ pack, overview, busy, onUse }: { pack: Pack; overview: Overview; busy: string; onUse(on: boolean): void }) {
  const on = !overview.packsOff.includes(pack.pack);
  const needed = !on && overview.pins.includes(`${pack.pack}@${pack.version}`);
  const exercises = Object.entries(pack.exercises ?? {});
  const scales = Object.entries(pack.scales ?? {});
  const name = packName(pack.pack);
  return (
    <li>
      <details>
        <summary><span><strong>{name}</strong><small>{pack.pack} {pack.version}, {exercises.length} {exercises.length === 1 ? "exercise" : "exercises"}{needed && ". Still in use, since another pack builds on it"}</small></span></summary>
        {pack.description && <p>{pack.description}</p>}
        <ul>{exercises.map(([id, e]) => <li key={id}>{title(id)} <small>{Object.keys(e.fields).map(words).join(", ")}</small></li>)}
          {scales.map(([id, s]) => <li key={id}>{title(id)} <small>scale from {s.levels[0]} to {s.levels.at(-1)}</small></li>)}</ul>
      </details>
      <input type="checkbox" role="switch" aria-label={`Use ${name}`} checked={on} disabled={!!busy} onChange={(e) => onUse(e.target.checked)} />
    </li>
  );
}

/** The browser fetches links, so the server never opens an address somebody else chose. */
async function fetchPack(link: string): Promise<string> {
  // GitHub's page for a file is not the file itself.
  const url = link.trim().replace(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\//, "https://raw.githubusercontent.com/$1/");
  if (!/^https:\/\//.test(url)) throw new Error("The link must start with https://");
  const response = await fetch(url).catch(() => {
    throw new Error("Could not open that link. Some sites do not allow it. Download the file and choose it here instead.");
  });
  if (!response.ok) throw new Error(`That link answered ${response.status}.`);
  return response.text();
}

function AddPack({ busy, run, reload }: Props) {
  const file = useRef<HTMLInputElement>(null);
  const [link, setLink] = useState("");
  const [yaml, setYaml] = useState("");
  return (
    <details className="add-pack">
      <summary>Add a pack</summary>
      <p className="hint">Packs are text files in the Open Exercise Specification's format. The AI reads them, so only add packs you trust.</p>
      <div className="row">
        <input type="url" aria-label="Link to a pack" placeholder="https://…/rowing.yaml" value={link} onChange={(e) => setLink(e.target.value)} />
        <button disabled={!!busy || !link.trim()} onClick={() => void run("Opening", async () => setYaml(await fetchPack(link)))}>Open link</button>
      </div>
      <button disabled={!!busy} onClick={() => file.current!.click()}><FileUp size={20} aria-hidden="true" /> Choose file</button>
      <input ref={file} type="file" accept=".yaml,.yml" hidden aria-label="Pack file" onChange={(e) => {
        const chosen = e.target.files?.[0];
        e.target.value = "";
        if (chosen) void run("Opening", async () => setYaml(await chosen.text()));
      }} />
      <textarea aria-label="Pack" className="code" rows={yaml ? 14 : 3} spellCheck={false} placeholder="Or paste it here" value={yaml} onChange={(e) => setYaml(e.target.value)} />
      <button className="primary" disabled={!!busy || !yaml.trim()} onClick={() => void run("Adding", async () => { await api.addPack(yaml); setYaml(""); setLink(""); await reload(); })}>Add pack</button>
      <p className="hint">An added version is kept for good, since sessions may depend on it. It can be turned off.</p>
    </details>
  );
}

const STARTER = `# Your own exercises and scales. A published version never changes:
# to change something, raise the version.
pack: my
version: "0.1"
scales:
  my_gym:
    levels: [green, blue, red, black]   # easiest to hardest
exercises:
  box_jump:
    description: Jump with both feet onto a box.
    fields: {reps: count, box_height: {dimension: length, show_as: cm}}
`;

function OwnPack({ overview, busy, run, reload }: Props) {
  const [yaml, setYaml] = useState(overview.ownPack ?? STARTER);
  return (
    <section>
      <h2>Your own exercises</h2>
      <p className="hint">Define exercises, or your gym's colours. To change something later, raise the version.</p>
      <details open={overview.ownPack !== null}>
        <summary>{overview.ownPack === null ? "Make your own pack" : "Edit your pack"}</summary>
        <textarea aria-label="Your pack" className="code" rows={16} spellCheck={false} value={yaml} onChange={(e) => setYaml(e.target.value)} />
        <button disabled={!!busy || yaml === overview.ownPack} onClick={() => void run("Publishing", async () => { await api.addPack(yaml); await reload(); })}>Publish</button>
      </details>
    </section>
  );
}
