import { useEffect, useRef, useState } from "react";
import { ChevronRight, FileUp } from "lucide-react";
import type { Pack } from "../src/core/types.ts";
import { instantIn } from "../src/core/time.ts";
import { api, timeZone, type Overview } from "./api.ts";
import { NamedIcon, SportIcon } from "./SportIcon.tsx";
import { iconOf, SPORT_ICONS, sportId, sportName } from "./sports.ts";
import { AmountInput, Labelled } from "./Editor.tsx";
import { showDay, title, words } from "./show.ts";
import { ThemePicker } from "./ThemePicker.tsx";
import { canAddToHomeScreen } from "./installed.ts";
import type { Run } from "./Logs.tsx";
import { canListen } from "./voice.ts";
import { cx, fields, hint, notice, page, primary, quiet, section } from "./ui.ts";

interface Props {
  overview: Overview;
  busy: string;
  run: Run;
  /** The sport of every session. */
  logged: string[];
  reload(): Promise<void>;
}

export function Settings(props: Props) {
  const { overview, busy, run, reload } = props;
  return (
    <main className={cx(page, "grid max-w-184 grid-cols-1 gap-8")}>
      <h1>Settings</h1>
      {canAddToHomeScreen && (
        <section className={section}>
          <h2>Use it as an app</h2>
          <p className={hint}>Tap Share in the browser, then <strong>Add to Home Screen</strong>. Save a session you are recording first, since the app does not get what is only kept in this browser.</p>
        </section>
      )}
      <You {...props} />
      <Sports {...props} />
      <Packs {...props} />
      <OwnPack key={overview.ownPack} {...props} />
      <section className={section}>
        <h2>Names it remembers</h2>
        {overview.aliases.length === 0 && <p className={hint}>None yet. When you explain what a name means, it is kept here.</p>}
        <ul>{overview.aliases.map((a) => (
          <li key={a.name} className="flex items-center justify-between"><span>“{a.name}” means {words(a.exercise)}</span><button className={quiet} disabled={!!busy} onClick={() => void run("Deleting", async () => { await api.deleteAlias(a.name); await reload(); })}>Forget</button></li>
        ))}</ul>
      </section>
      <section className={section}>
        <h2>Theme</h2>
        <ThemePicker />
      </section>
      <section className={section}>
        <h2>This server</h2>
        <dl className="grid gap-2">
          <div><dt className="text-xs text-muted">AI model</dt><dd className="wrap-anywhere">{overview.model ?? "None"}</dd></div>
          <div><dt className="text-xs text-muted">Speech to text</dt><dd className="wrap-anywhere">{overview.transcriber ?? "None, so use your keyboard's dictation"}</dd>{overview.transcriber && <SpeechStatus />}</div>
        </dl>
        <p className={hint}>Chosen in the server's .env file. <a href="https://github.com/nkskaare/okt">Source code</a>, under the AGPL-3.0 licence.</p>
      </section>
    </main>
  );
}

/** Two things can be missing besides the setting: the speech server, and HTTPS. */
function SpeechStatus() {
  const [problem, setProblem] = useState<string | null>("Checking…");
  useEffect(() => void api.speechProblem().then((s) => setProblem(s.problem), (e: Error) => setProblem(e.message)), []);
  const blocked = !canListen();
  return (
    <>
      <dd className={problem ? cx(notice, "wrap-anywhere") : hint}>{problem ?? "Running."}</dd>
      {blocked && <dd className={notice}>The browser blocks the microphone here, since this page is not on HTTPS. Open it at its https:// address.</dd>}
    </>
  );
}

const packName = (pack: string) => (pack === "my" ? "Your own" : pack === "core" ? "Strength" : sportName(pack));

function You({ overview: { height, bodyMass, dimensions }, busy, run, reload }: Props) {
  const [tall, setTall] = useState(height ?? undefined);
  const [weight, setWeight] = useState(bodyMass?.value);
  const newHeight = tall !== (height ?? undefined);
  const newWeight = weight !== undefined && weight !== bodyMass?.value;
  return (
    <section className={section}>
      <h2>You</h2>
      <form className={fields} onSubmit={(e) => { e.preventDefault(); void run("Saving", async () => {
        if (newHeight) await api.setHeight(tall ?? null);
        if (newWeight) await api.addMeasurement({ at: instantIn(new Date(), timeZone), dimension: "body_mass", value: weight });
        await reload();
      }); }}>
        <Labelled label="Height cm"><AmountInput label="Height" value={tall} dimension="length" showAs="cm" dimensions={dimensions} onChange={setTall} /></Labelled>
        <Labelled label="Weight kg"><AmountInput label="Weight" value={weight} dimension="body_mass" dimensions={dimensions} onChange={setWeight} /></Labelled>
        <button className={newHeight || newWeight ? primary : undefined} disabled={!!busy || !(newHeight || newWeight) || typeof tall === "string" || typeof weight === "string"}>Save</button>
      </form>
      <p className={hint}>{bodyMass && `Weighed ${showDay(bodyMass.at.slice(0, 10))}. `}New sessions use your weight for exercises such as pull-ups. Each new weight is kept with its date, so earlier sessions do not change.</p>
    </section>
  );
}

/** Every sport in the logs and plans, each with its icon. */
function Sports({ overview, logged, busy, run, reload }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const chosen = overview.sportIcons;
  const planned = overview.plans.flatMap((p) => p.plan.sessions?.flatMap((s) => s.sport ?? []) ?? []);
  const sports = [...new Set([...logged, ...planned].map(sportId).filter(Boolean).concat(Object.keys(chosen)))].sort((a, b) => sportName(a).localeCompare(sportName(b)));
  const choose = (sport: string, icon: string | null) => void run("Saving", async () => { await api.setSportIcon(sport, icon); await reload(); });
  return (
    <section className={section}>
      <h2>Sports</h2>
      <p className={hint}>{sports.length ? "From your sessions and plans. Each gets an icon from its name. Choose another if it does not fit." : "The sports you log or plan are shown here, and you can choose their icons."}</p>
      <ul>{sports.map((sport) => (
        <li key={sport} className="border-b border-line">
          <button className="flex min-h-12 w-full items-center gap-3 border-transparent bg-transparent px-0 text-left" aria-expanded={open === sport} onClick={() => setOpen(open === sport ? null : sport)}><SportIcon sport={sport} size={22} />{sportName(sport)}</button>
          {open === sport && (
            <div className="grid gap-2 pb-4">
              <div role="radiogroup" aria-label={`Icon for ${sportName(sport)}`} className="flex flex-wrap gap-1">{SPORT_ICONS.map((icon) => {
                const on = iconOf(sport, chosen) === icon;
                return <button key={icon} type="button" role="radio" aria-checked={on} aria-label={words(icon.replaceAll("-", "_"))} title={words(icon.replaceAll("-", "_"))} disabled={!!busy} onClick={() => !on && choose(sport, icon)}
                  className={cx("grid size-11 place-items-center p-0", on ? "border-accent bg-accent text-on-accent" : "border-transparent bg-transparent")}><NamedIcon name={icon} size={22} /></button>;
              })}</div>
              {Object.hasOwn(chosen, sport) && <button className={cx(quiet, "justify-self-start px-0")} disabled={!!busy} onClick={() => choose(sport, null)}>Use the automatic one</button>}
            </div>
          )}
        </li>
      ))}</ul>
    </section>
  );
}

function Packs(props: Props) {
  const { overview, busy, run, reload } = props;
  const shown = [...overview.latest]
    .sort((a, b) => packName(a.pack).localeCompare(packName(b.pack)));
  return (
    <section className={section}>
      <h2>Exercise packs</h2>
      <p className={hint}>What new sessions can use, and what the AI knows. Earlier sessions keep the packs they were logged with.</p>
      <ul>{shown.map((pack) => <PackRow key={pack.pack} {...{ pack, overview, busy }} onUse={(on) => void run("Saving", async () => { await api.usePack(pack.pack, on); await reload(); })} />)}</ul>
      <AddPack {...props} />
    </section>
  );
}

const SWITCH = cx("relative mt-4 h-7 w-12 shrink-0 cursor-pointer appearance-none rounded-full p-0 checked:border-accent checked:bg-accent",
  "before:absolute before:top-[3px] before:left-[3px] before:size-5 before:rounded-full before:bg-muted before:transition-[left] checked:before:left-[23px] checked:before:bg-on-accent");

function PackRow({ pack, overview, busy, onUse }: { pack: Pack; overview: Overview; busy: string; onUse(on: boolean): void }) {
  const on = !overview.packsOff.includes(pack.pack);
  const needed = !on && overview.pins.includes(`${pack.pack}@${pack.version}`);
  const exercises = Object.entries(pack.exercises ?? {});
  const scales = Object.entries(pack.scales ?? {});
  const name = packName(pack.pack);
  return (
    <li className="flex items-start gap-4 border-b border-line">
      <details className="group min-w-0 flex-1">
        <summary className="flex min-h-15 items-center gap-2 text-base text-ink [&::-webkit-details-marker]:hidden"><ChevronRight size={18} aria-hidden="true" className="shrink-0 text-muted group-open:rotate-90" /><span><strong>{name}</strong><small className="block">{pack.pack} {pack.version}, {exercises.length} {exercises.length === 1 ? "exercise" : "exercises"}{needed && ". Still in use, since another pack builds on it"}</small></span></summary>
        {pack.description && <p className="mb-2">{pack.description}</p>}
        <ul className="columns-[14rem] pb-4 text-sm">{exercises.map(([id, e]) => <li key={id} className="break-inside-avoid py-0.5">{title(id)} <small>{Object.keys(e.fields).map(words).join(", ")}</small></li>)}
          {scales.map(([id, s]) => <li key={id} className="break-inside-avoid py-0.5">{title(id)} <small>scale from {s.levels[0]} to {s.levels.at(-1)}</small></li>)}</ul>
      </details>
      <input type="checkbox" role="switch" className={SWITCH} aria-label={`Use ${name}`} checked={on} disabled={!!busy} onChange={(e) => onUse(e.target.checked)} />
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
    <details className="open:space-y-2">
      <summary>Add a pack</summary>
      <p className={hint}>Packs are text files in the Open Exercise Specification's format. The AI reads them, so only add packs you trust.</p>
      <div className="flex gap-2">
        <input type="url" aria-label="Link to a pack" placeholder="https://…/rowing.yaml" value={link} onChange={(e) => setLink(e.target.value)} />
        <button className="shrink-0" disabled={!!busy || !link.trim()} onClick={() => void run("Opening", async () => setYaml(await fetchPack(link)))}>Open link</button>
      </div>
      <button className="flex items-center gap-2" disabled={!!busy} onClick={() => file.current!.click()}><FileUp size={20} aria-hidden="true" />Choose file</button>
      <input ref={file} type="file" accept=".yaml,.yml" hidden aria-label="Pack file" onChange={(e) => {
        const chosen = e.target.files?.[0];
        e.target.value = "";
        if (chosen) void run("Opening", async () => setYaml(await chosen.text()));
      }} />
      <textarea aria-label="Pack" className="font-mono text-sm" rows={yaml ? 14 : 3} spellCheck={false} placeholder="Or paste it here" value={yaml} onChange={(e) => setYaml(e.target.value)} />
      <button className={primary} disabled={!!busy || !yaml.trim()} onClick={() => void run("Adding", async () => { await api.addPack(yaml); setYaml(""); setLink(""); await reload(); })}>Add pack</button>
      <p className={hint}>An added version is kept for good, since sessions may depend on it. It can be turned off.</p>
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
    <section className={section}>
      <h2>Your own exercises</h2>
      <p className={hint}>Define exercises, or your gym's colours. To change something later, raise the version.</p>
      <details className="open:space-y-2" open={overview.ownPack !== null}>
        <summary>{overview.ownPack === null ? "Make your own pack" : "Edit your pack"}</summary>
        <textarea aria-label="Your pack" className="font-mono text-sm" rows={16} spellCheck={false} value={yaml} onChange={(e) => setYaml(e.target.value)} />
        <button disabled={!!busy || yaml === overview.ownPack} onClick={() => void run("Publishing", async () => { await api.addPack(yaml); await reload(); })}>Publish</button>
      </details>
    </section>
  );
}
