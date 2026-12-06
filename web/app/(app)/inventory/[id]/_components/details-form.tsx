"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { sendJson } from "@/lib/api-client";
import { toStoredAmount, unitLabel, type Unit, type UnitChoice } from "@/lib/units";

type Values = { name: string; cost: string; min: string; max: string };
type Props = { ingredientId: number; unit: Unit; units: UnitChoice; initial: Values };

// Edit name, cost per unit and stock levels. Only the fields that changed are
// sent, so nothing else is touched. The unit itself can never change.
export function DetailsForm({ ingredientId, unit, units, initial }: Props) {
  const router = useRouter();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (key: keyof Values) => String(form.get(key) ?? "").trim();
    setDone("");

    const body: Record<string, string | null> = {};
    const found: Record<string, string> = {};
    if (text("name") !== initial.name) body.name = text("name");
    if (text("cost") !== initial.cost) body.cost_per_unit = text("cost") || null; // empty clears it
    for (const [key, field] of [["min", "min_level"], ["max", "max_level"]] as const) {
      if (text(key) === initial[key]) continue;
      if (!text(key)) {
        body[field] = null;
        continue;
      }
      const amount = toStoredAmount(text(key), unit, units);
      if (amount.ok) body[field] = amount.value;
      else found[field] = amount.error;
    }
    if (Object.keys(found).length > 0) return setErrors(found);
    if (Object.keys(body).length === 0) return setDone("Nothing changed.");

    setPending(true);
    setErrors({});
    const result = await sendJson("PATCH", `/api/ingredients/${ingredientId}`, body);
    setPending(false);
    if (!result.ok) return setErrors(result.status === 409 ? { name: result.error } : { ...result.fields, form: result.error });
    setDone("Saved.");
    router.refresh();
  }

  const shown = unitLabel(unit, units);
  return (
    <Card className="gap-4 px-5 py-5">
      <h2 className="text-lg font-semibold">Edit details</h2>
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field id="e-name" label="Name" error={errors.name}>
          <Input id="e-name" name="name" defaultValue={initial.name} maxLength={100} className="h-11" aria-describedby="e-name-msg" />
        </Field>
        <Field id="e-cost" label={`Cost per ${unit} (฿)`} hint="Changes are written to the audit log" error={errors.cost_per_unit}>
          <Input id="e-cost" name="cost" defaultValue={initial.cost} inputMode="decimal" className="h-11" aria-describedby="e-cost-msg" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field id="e-min" label={`Minimum (${shown})`} error={errors.min_level}>
            <Input id="e-min" name="min" defaultValue={initial.min} inputMode="decimal" className="h-11" aria-describedby="e-min-msg" />
          </Field>
          <Field id="e-max" label={`Maximum (${shown})`} error={errors.max_level}>
            <Input id="e-max" name="max" defaultValue={initial.max} inputMode="decimal" className="h-11" aria-describedby="e-max-msg" />
          </Field>
        </div>
        {errors.form && <p className="text-sm text-destructive">{errors.form}</p>}
        {done && <p role="status" className="text-sm font-medium text-primary">{done}</p>}
        <Button type="submit" variant="outline" disabled={pending} className="h-11">
          {pending ? "Saving…" : "Save details"}
        </Button>
      </form>
    </Card>
  );
}
