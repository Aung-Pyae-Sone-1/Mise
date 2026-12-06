"use client";

import { useState } from "react";
import { THEME_COOKIE, type ThemeChoice } from "@/lib/theme";

const OPTIONS: { value: ThemeChoice; label: string; hint: string }[] = [
  { value: "system", label: "Same as this device", hint: "Follows the phone or computer, also when it switches at night" },
  { value: "light", label: "Light", hint: "Always light" },
  { value: "dark", label: "Dark", hint: "Always dark" },
];

// Saved in this browser only, for a year. A plain function outside the component,
// like the g/kg switch: components must not change the outside world while they draw.
function saveChoice(value: ThemeChoice) {
  document.cookie = `${THEME_COOKIE}=${value}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
  window.miseApplyTheme?.(); // the script in app/layout.tsx reads the cookie again: new colours at once
}

export function ThemeSwitch({ current }: { current: ThemeChoice }) {
  const [choice, setChoice] = useState(current);

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="sr-only">Colours</legend>
      {OPTIONS.map((option) => (
        <label
          key={option.value}
          className={
            "flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border px-4 py-2.5 " +
            (choice === option.value ? "border-primary bg-primary/5" : "hover:bg-muted")
          }
        >
          <input
            type="radio"
            name="theme"
            value={option.value}
            checked={choice === option.value}
            onChange={() => {
              setChoice(option.value);
              saveChoice(option.value);
            }}
            className="size-4 accent-primary"
          />
          <span className="flex flex-col">
            <span className="font-medium">{option.label}</span>
            <span className="text-sm text-muted-foreground">{option.hint}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
