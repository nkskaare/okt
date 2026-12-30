import { useState } from "react";
import { COLOR_NAMES, hardToRead, parseTheme, THEMES } from "./themes.ts";
import { colorsOf, useTheme } from "./use-theme.ts";

export function ThemePicker() {
  const [choice, setChoice] = useTheme();
  const colors = colorsOf(choice);
  const [pasted, setPasted] = useState("");
  const faint = hardToRead(colors);
  return (
    <details className="settings">
      <summary>Theme: {choice.name}</summary>
      <div className="themes" role="radiogroup" aria-label="Theme">
        {["System", ...Object.keys(THEMES), "Custom"].map((name) => {
          const c = colorsOf({ ...choice, name });
          return (
            <label key={name} style={{ background: c.background, color: c.text, borderColor: c.muted }}>
              <input type="radio" name="theme" checked={choice.name === name} onChange={() => setChoice({ ...choice, name })} style={{ accentColor: c.accent }} />
              {name}
              <span aria-hidden="true" style={{ background: c.accent }} />
            </label>
          );
        })}
      </div>
      {choice.name !== "Custom" ? (
        <button onClick={() => setChoice({ name: "Custom", custom: colors })}>Make my own from this</button>
      ) : (
        <>
          <div className="fields">
            {COLOR_NAMES.map((name) => (
              <label className="field" key={name}><span>{name}</span>
                <input type="color" value={colors[name]} onChange={(e) => setChoice({ name: "Custom", custom: { ...colors, [name]: e.target.value } })} />
              </label>
            ))}
          </div>
          {faint.length > 0 && <p className="notice">Hard to read on this background: {faint.join(", ")}.</p>}
          <label className="field"><span>As text, to copy or paste</span>
            <textarea className="code" rows={10} spellCheck={false} value={pasted || JSON.stringify(colors, null, 2)} aria-invalid={pasted !== ""}
              onChange={(e) => {
                const custom = parseTheme(e.target.value);
                setPasted(custom ? "" : e.target.value);
                if (custom) setChoice({ name: "Custom", custom });
              }} />
          </label>
        </>
      )}
    </details>
  );
}
