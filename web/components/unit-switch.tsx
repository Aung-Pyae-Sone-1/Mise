"use client";

import { UNIT_COOKIE, type UnitChoice } from "@/lib/units";

const OPTIONS: { value: UnitChoice; label: string }[] = [
  { value: "small", label: "g, ml" },
  { value: "large", label: "kg, L" },
];

// Saved in this browser only, for a year. A plain function outside the component:
// React's rules keep components from changing the outside world while they draw.
function saveChoice(value: UnitChoice) {
  document.cookie = `${UNIT_COOKIE}=${value}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
}

// The g / kg switch in the top bar. It saves the choice in a cookie in this
// browser (for a year), then reloads, so every amount on the page is shown again
// in the new unit. Nothing is sent to the server's database.
export function UnitSwitch({ current }: { current: UnitChoice }) {
  function choose(value: UnitChoice) {
    if (value === current) return;
    saveChoice(value);
    window.location.reload();
  }

  return (
    <div role="group" aria-label="Units for amounts" className="flex rounded-md bg-bar-foreground/10 p-0.5">
      {OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === current}
          onClick={() => choose(option.value)}
          className={
            "min-h-9 rounded px-2.5 text-sm focus-visible:ring-2 focus-visible:ring-bar-foreground/60 focus-visible:outline-none " +
            (option.value === current ? "bg-bar-foreground font-semibold text-bar" : "text-bar-foreground/75 hover:text-bar-foreground")
          }
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
