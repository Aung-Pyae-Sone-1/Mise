"use client";

import { useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  APPEARANCE_COOKIES,
  DEFAULT_APPEARANCE,
  FONTS,
  PALETTES,
  TEXT_SIZES,
  THEME_COOKIE,
  type Appearance,
  type TextSize,
} from "@/lib/theme";

const MODES = [
  { id: "system", label: "Same as this device" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
] as const;

const COOKIE_FOR: Record<keyof Appearance, string> = { mode: THEME_COOKIE, ...APPEARANCE_COOKIES };

// Saved in this browser only, for a year. A plain function outside the component,
// like the g/kg switch: components must not change the outside world while they draw.
function save(next: Appearance) {
  for (const key of Object.keys(next) as (keyof Appearance)[]) {
    document.cookie = `${COOKIE_FOR[key]}=${next[key]}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
  }
  window.miseApplyTheme?.(); // the script in app/layout.tsx reads the cookies again: new look at once
}

export function AppearanceSettings({ current }: { current: Appearance }) {
  const [choice, setChoice] = useState(current);

  function change(next: Appearance) {
    setChoice(next);
    save(next);
  }
  const set = <K extends keyof Appearance>(key: K, value: Appearance[K]) => change({ ...choice, [key]: value });
  const isDefault = (Object.keys(DEFAULT_APPEARANCE) as (keyof Appearance)[]).every((k) => choice[k] === DEFAULT_APPEARANCE[k]);

  return (
    <div className="flex flex-col gap-6">
      <Group legend="Light or dark">
        <div className="grid gap-2 sm:grid-cols-3">
          {MODES.map((m) => (
            <Choice key={m.id} name="mode" checked={choice.mode === m.id} onSelect={() => set("mode", m.id)}>
              <span className="font-medium">{m.label}</span>
            </Choice>
          ))}
        </div>
      </Group>

      <Group legend="Colour theme" hint="Alerts keep their colours in every theme: red is always urgent, amber always a warning.">
        <div className="grid gap-2 sm:grid-cols-2">
          {PALETTES.map((p) => (
            <Choice key={p.id} name="palette" checked={choice.palette === p.id} onSelect={() => set("palette", p.id)} stacked>
              {/* A tiny picture of the theme: data-palette on this element alone gives
                  it that theme's colours (globals.css), in the current light or dark mode. */}
              <span data-palette={p.id} aria-hidden className="block w-full overflow-hidden rounded-md border bg-background">
                <span className="block h-2.5 bg-bar" />
                <span className="flex items-center gap-2 p-2">
                  <span className="flex flex-1 flex-col gap-1 rounded bg-card p-1.5">
                    <span className="h-1.5 w-3/4 rounded-full bg-foreground" />
                    <span className="h-1.5 w-1/2 rounded-full bg-muted-foreground" />
                  </span>
                  <span className="h-5 w-8 rounded bg-primary" />
                </span>
              </span>
              <span className="font-medium">{p.label}</span>
              <span className="text-sm text-muted-foreground">
                {p.hint}. {p.suits}.
              </span>
            </Choice>
          ))}
        </div>
      </Group>

      <Group legend="Font">
        {/* Small and plain: each name is written in its own font, which is the preview. */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {FONTS.map((f) => (
            <Choice key={f.id} name="font" checked={choice.font === f.id} onSelect={() => set("font", f.id)}>
              <span className="text-sm font-medium" style={{ fontFamily: `var(${f.cssVar})` }} title={f.hint}>
                {f.short}
              </span>
            </Choice>
          ))}
        </div>
      </Group>

      <TextSizeSlider value={choice.text} onChange={(id) => set("text", id)} />

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" className="h-11" disabled={isDefault} onClick={() => change(DEFAULT_APPEARANCE)}>
          Back to the Mise look
        </Button>
        <span className="text-sm text-muted-foreground">Saved in this browser only, so each device can look different.</span>
      </div>
    </div>
  );
}

function Group({ legend, hint, children }: { legend: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 font-semibold">{legend}</legend>
      {hint && <p className="-mt-1 text-sm text-muted-foreground">{hint}</p>}
      {children}
    </fieldset>
  );
}

// One option: a real radio button inside a label, so keyboard and screen readers
// work as usual (arrow keys move within a group).
function Choice({
  name,
  checked,
  onSelect,
  stacked,
  children,
}: {
  name: string;
  checked: boolean;
  onSelect: () => void;
  stacked?: boolean;
  children: ReactNode;
}) {
  return (
    <label
      className={
        "flex min-h-11 cursor-pointer gap-3 rounded-lg border px-3 py-2.5 " +
        (stacked ? "items-start " : "items-center ") +
        (checked ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted")
      }
    >
      <input type="radio" name={name} checked={checked} onChange={onSelect} className={"size-4 shrink-0 accent-primary " + (stacked ? "mt-1" : "")} />
      <span className={stacked ? "flex min-w-0 flex-1 flex-col gap-1.5" : "flex flex-col"}>{children}</span>
    </label>
  );
}

// Text size as a slider, like the one in iPhone settings: a small A, a thin
// track with a tick at each stop, a big A, no box around it. It is the browser's
// own range input (styled by .size-slider in globals.css), so arrow keys, touch
// and screen readers work as usual; aria-valuetext reads out the stop's name.
function TextSizeSlider({ value, onChange }: { value: TextSize; onChange: (id: TextSize) => void }) {
  const id = useId();
  const index = TEXT_SIZES.findIndex((t) => t.id === value);
  const last = TEXT_SIZES.length - 1;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="font-semibold">
          Text size
        </label>
        <span className="text-sm text-muted-foreground" aria-hidden>
          {TEXT_SIZES[index].label}
        </span>
      </div>
      <div className="flex items-center gap-4 py-1">
        <span className="w-4 text-center text-sm leading-none" aria-hidden>
          A
        </span>
        <div className="relative flex-1">
          {/* A tick at each stop, behind the track and the thumb. The thumb is 28px
              wide, so the stops sit 14px in from each end. */}
          <div className="pointer-events-none absolute inset-x-0 top-1/2 h-3 -translate-y-1/2" aria-hidden>
            {TEXT_SIZES.map((t, i) => (
              <span
                key={t.id}
                className="absolute top-0 h-3 w-[3px] -translate-x-1/2 rounded-full bg-input"
                style={{ left: `calc(14px + (100% - 28px) * ${i / last})` }}
              />
            ))}
          </div>
          <input
            id={id}
            type="range"
            min={0}
            max={last}
            step={1}
            value={index}
            onChange={(e) => onChange(TEXT_SIZES[Number(e.target.value)].id)}
            aria-valuetext={TEXT_SIZES[index].label}
            className="size-slider relative"
          />
        </div>
        <span className="w-6 text-center text-2xl leading-none" aria-hidden>
          A
        </span>
      </div>
    </div>
  );
}
