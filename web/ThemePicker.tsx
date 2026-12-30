import { useState } from "react";
import { COLOR_NAMES, hardToRead, parseTheme, THEMES } from "./themes.ts";
import { Labelled } from "./Editor.tsx";
import { colorsOf, useTheme } from "./use-theme.ts";
import { fields, notice } from "./ui.ts";

export function ThemePicker() {
  const [choice, setChoice] = useTheme();
  const colors = colorsOf(choice);
  const [pasted, setPasted] = useState("");
  const faint = hardToRead(colors);
  return (
    <>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-2" role="radiogroup" aria-label="Theme">
        {["System", ...Object.keys(THEMES), "Custom"].map((name) => {
          const c = colorsOf({ ...choice, name });
          return (
            <label key={name} className="flex min-h-11 cursor-pointer items-center gap-2 rounded border px-2.5 py-1.5" style={{ background: c.background, color: c.text, borderColor: c.muted }}>
              <input type="radio" name="theme" checked={choice.name === name} onChange={() => setChoice({ ...choice, name })} style={{ accentColor: c.accent }} />
              {name}
              <span aria-hidden="true" className="ml-auto size-4" style={{ background: c.accent }} />
            </label>
          );
        })}
      </div>
      {choice.name !== "Custom" ? (
        <button className="justify-self-start" onClick={() => setChoice({ name: "Custom", custom: colors })}>Make my own from this</button>
      ) : (
        <>
          <div className={fields}>
            {COLOR_NAMES.map((name) => (
              <Labelled key={name} label={name}>
                <input type="color" className="p-1" value={colors[name]} onChange={(e) => setChoice({ name: "Custom", custom: { ...colors, [name]: e.target.value } })} />
              </Labelled>
            ))}
          </div>
          {faint.length > 0 && <p className={notice}>Hard to read on this background: {faint.join(", ")}.</p>}
          <Labelled label="As text, to copy or paste">
            <textarea className="font-mono text-sm" rows={10} spellCheck={false} value={pasted || JSON.stringify(colors, null, 2)} aria-invalid={pasted !== ""}
              onChange={(e) => {
                const custom = parseTheme(e.target.value);
                setPasted(custom ? "" : e.target.value);
                if (custom) setChoice({ name: "Custom", custom });
              }} />
          </Labelled>
        </>
      )}
    </>
  );
}
