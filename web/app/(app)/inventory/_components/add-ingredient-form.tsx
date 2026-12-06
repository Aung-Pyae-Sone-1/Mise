"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { sendJson } from "@/lib/api-client";
import { toStoredAmount, unitLabel, type Unit, type UnitChoice } from "@/lib/units";

type Errors = Record<string, string>;

// "Add ingredient": a button that opens a small form. Owner and staff may both add.
// Amounts typed in kg or L are turned into g or ml here, before sending.
export function AddIngredientForm({ units }: { units: UnitChoice }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [unit, setUnit] = useState<Unit>("g");
  const [errors, setErrors] = useState<Errors>({});
  const [pending, setPending] = useState(false);

  if (!open) {
    return (
      <Button type="button" className="h-11 px-4" onClick={() => setOpen(true)}>
        Add ingredient
      </Button>
    );
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (key: string) => String(form.get(key) ?? "").trim();
    const found: Errors = {};
    const body: Record<string, string> = { name: text("name"), unit };

    // Optional amounts: empty means "not set"; otherwise convert to the stored unit.
    for (const key of ["min_level", "max_level"] as const) {
      if (!text(key)) continue;
      const amount = toStoredAmount(text(key), unit, units);
      if (amount.ok) body[key] = amount.value;
      else found[key] = amount.error;
    }
    if (text("cost_per_unit")) body.cost_per_unit = text("cost_per_unit");
    if (Object.keys(found).length > 0) return setErrors(found);

    setPending(true);
    setErrors({});
    const result = await sendJson<{ ingredient: { id: number } }>("POST", "/api/ingredients", body);
    setPending(false);
    if (result.ok) return router.push(`/inventory/${result.data.ingredient.id}`); // its page: add the first delivery there
    if (result.status === 409) return setErrors({ name: result.error }); // "That name is already used"
    setErrors({ ...result.fields, form: result.error }); // for example "minimum above maximum"
  }

  const shown = unitLabel(unit, units);
  return (
    <Card className="basis-full gap-4 px-6 py-5">
      <h2 className="text-lg font-semibold">Add ingredient</h2>
      <form onSubmit={onSubmit} className="grid gap-4 md:grid-cols-[2fr_1fr_1fr_1fr_1fr]" noValidate>
        <Field id="new-name" label="Name" error={errors.name}>
          <Input id="new-name" name="name" required maxLength={100} className="h-11" aria-describedby="new-name-msg" />
        </Field>
        <Field id="new-unit" label="Measured in" hint="Cannot change later">
          <select
            id="new-unit"
            value={unit}
            onChange={(e) => setUnit(e.target.value as Unit)}
            className="h-11 rounded-lg border border-input bg-card px-2.5"
            aria-describedby="new-unit-msg"
          >
            <option value="g">grams (g)</option>
            <option value="ml">millilitres (ml)</option>
            <option value="pcs">pieces (pcs)</option>
          </select>
        </Field>
        <Field id="new-cost" label={`Cost per ${unit} (฿)`} hint="Optional" error={errors.cost_per_unit}>
          <Input id="new-cost" name="cost_per_unit" inputMode="decimal" className="h-11" aria-describedby="new-cost-msg" />
        </Field>
        <Field id="new-min" label={`Minimum (${shown})`} hint="Optional" error={errors.min_level}>
          <Input id="new-min" name="min_level" inputMode="decimal" className="h-11" aria-describedby="new-min-msg" />
        </Field>
        <Field id="new-max" label={`Maximum (${shown})`} hint="Optional" error={errors.max_level}>
          <Input id="new-max" name="max_level" inputMode="decimal" className="h-11" aria-describedby="new-max-msg" />
        </Field>
        {errors.form && <p className="text-sm text-destructive md:col-span-5">{errors.form}</p>}
        <div className="flex gap-3 md:col-span-5">
          <Button type="submit" disabled={pending} className="h-11 px-5">
            {pending ? "Adding…" : "Add"}
          </Button>
          <Button type="button" variant="outline" className="h-11 px-5" onClick={() => setOpen(false)}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}
