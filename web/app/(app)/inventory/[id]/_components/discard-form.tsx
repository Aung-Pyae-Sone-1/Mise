"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { sendJson } from "@/lib/api-client";
import { toStoredAmount, unitLabel, type Unit, type UnitChoice } from "@/lib/units";

type Props = { ingredientId: number; unit: Unit; units: UnitChoice; stockNow: string };

// Record stock thrown away or lost. The server takes it from the batch that
// expires first, and refuses more than the stock on record.
export function DiscardForm({ ingredientId, unit, units, stockNow }: Props) {
  const router = useRouter();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const text = (key: string) => String(form.get(key) ?? "").trim();
    setDone("");

    const qty = toStoredAmount(text("qty"), unit, units);
    if (!qty.ok) return setErrors({ qty: `Quantity ${qty.error}` });
    const body: Record<string, string> = { reason: text("reason"), qty: qty.value };
    if (text("note")) body.note = text("note");

    setPending(true);
    setErrors({});
    const result = await sendJson("POST", `/api/ingredients/${ingredientId}/adjustments`, body);
    setPending(false);
    // 409: more than the stock on record. The server's own detail is in g, so we
    // show its message with the stock in the chosen unit instead.
    if (!result.ok) return setErrors(result.status === 409 ? { qty: `${result.error} (${stockNow})` } : { ...result.fields, form: result.error });
    formElement.reset();
    setDone("Recorded.");
    router.refresh();
  }

  return (
    <Card className="gap-4 px-5 py-5">
      <h2 className="text-lg font-semibold">Record a discard or loss</h2>
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <fieldset className="flex flex-wrap gap-x-6 gap-y-1">
          <legend className="mb-1.5 text-sm font-medium">What happened?</legend>
          <label className="flex min-h-11 items-center gap-2">
            <input type="radio" name="reason" value="discard" defaultChecked className="size-4 accent-primary" /> Thrown away
          </label>
          <label className="flex min-h-11 items-center gap-2">
            <input type="radio" name="reason" value="loss" className="size-4 accent-primary" /> Lost or spilled
          </label>
        </fieldset>
        <Field id="x-qty" label={`Quantity (${unitLabel(unit, units)})`} hint={`In stock now: ${stockNow}`} error={errors.qty}>
          <Input id="x-qty" name="qty" inputMode="decimal" required className="h-11" aria-describedby="x-qty-msg" />
        </Field>
        <Field id="x-note" label="Note" hint="Optional, for example “fridge failed”" error={errors.note}>
          <Input id="x-note" name="note" maxLength={200} className="h-11" aria-describedby="x-note-msg" />
        </Field>
        {errors.form && <p className="text-sm text-destructive">{errors.form}</p>}
        {done && <p role="status" className="text-sm font-medium text-primary">{done}</p>}
        <Button type="submit" variant="outline" disabled={pending} className="h-11">
          {pending ? "Recording…" : "Record"}
        </Button>
      </form>
    </Card>
  );
}
