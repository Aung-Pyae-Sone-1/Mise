"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { sendJson } from "@/lib/api-client";
import { toStoredAmount, type Unit, type UnitChoice } from "@/lib/units";

type Props = { dishId: number; ingredientId: number; unit: Unit; units: UnitChoice; current: string; unitText: string };

// Owner only: change one recipe amount, or remove it. Removing keeps the line
// when recipe learning has a value for it (the server decides; see removeRecipeQty).
export function RecipeLineActions({ dishId, ingredientId, unit, units, current, unitText }: Props) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(current);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const url = `/api/menu-items/${dishId}/recipe/${ingredientId}`;

  async function save() {
    const amount = toStoredAmount(value, unit, units);
    if (!amount.ok) return setError(`Amount ${amount.error}`);
    setPending(true);
    const result = await sendJson("PUT", url, { manual_qty: amount.value });
    setPending(false);
    if (!result.ok) return setError(result.fields.manual_qty ? `Amount ${result.fields.manual_qty}` : result.error);
    setEditing(false);
    setError("");
    router.refresh();
  }

  async function remove() {
    setPending(true);
    const result = await sendJson("DELETE", url);
    setPending(false);
    if (!result.ok) return setError(result.error);
    router.refresh();
  }

  if (editing) {
    return (
      <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
        <label htmlFor={`qty-${ingredientId}`} className="sr-only">
          Amount per serving in {unitText}
        </label>
        <Input
          id={`qty-${ingredientId}`}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          inputMode="decimal"
          className="h-10 w-24 text-right"
          aria-describedby={error ? `qty-${ingredientId}-msg` : undefined}
        />
        <span className="text-sm text-muted-foreground">{unitText}</span>
        <Button type="button" className="h-10" disabled={pending} onClick={save}>
          Save
        </Button>
        <Button type="button" variant="ghost" className="h-10" onClick={() => (setEditing(false), setValue(current), setError(""))}>
          Cancel
        </Button>
        {error && (
          <span id={`qty-${ingredientId}-msg`} className="basis-full text-right text-sm text-destructive">
            {error}
          </span>
        )}
      </span>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-1">
      <Button
        type="button"
        variant="ghost"
        className="h-11 text-primary"
        onClick={() => {
          setValue(current); // always start from the amount saved now
          setError("");
          setEditing(true);
        }}
      >
        {current ? "Edit" : "Set"}
      </Button>
      {current && (
        <Button type="button" variant="ghost" className="h-11 text-destructive" disabled={pending} onClick={remove}>
          Remove
        </Button>
      )}
      {error && <span className="basis-full text-right text-sm text-destructive">{error}</span>}
    </span>
  );
}
