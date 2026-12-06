"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { sendJson } from "@/lib/api-client";
import { toStoredAmount, unitLabel, type Unit, type UnitChoice } from "@/lib/units";

type Props = { ingredientId: number; unit: Unit; units: UnitChoice; today: string; currentCost: string };

// Record a delivery. The server saves it as received today (the business day)
// and, without a cost, uses the ingredient's current cost per unit.
export function DeliveryForm({ ingredientId, unit, units, today, currentCost }: Props) {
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
    if (!qty.ok) return setErrors({ qty_received: `Quantity ${qty.error}` });
    // "YYYY-MM-DD" texts sort like dates. The database refuses it too; this says it clearly.
    if (text("expires_at") && text("expires_at") < today) return setErrors({ expires_at: "cannot be before today" });

    const body: Record<string, string | null> = { qty_received: qty.value, expires_at: text("expires_at") || null };
    if (text("unit_cost")) body.unit_cost = text("unit_cost");

    setPending(true);
    setErrors({});
    const result = await sendJson("POST", `/api/ingredients/${ingredientId}/batches`, body);
    setPending(false);
    if (!result.ok) return setErrors({ ...result.fields, form: result.error });
    formElement.reset();
    setDone("Delivery added.");
    router.refresh(); // draw the page again from the server: new stock, batch and history
  }

  const shown = unitLabel(unit, units);
  return (
    <Card className="gap-4 px-5 py-5">
      <h2 className="text-lg font-semibold">Add a delivery</h2>
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field id="d-qty" label={`Quantity received (${shown})`} error={errors.qty_received}>
          <Input id="d-qty" name="qty" inputMode="decimal" required className="h-11" aria-describedby="d-qty-msg" />
        </Field>
        <Field id="d-exp" label="Expiry date" hint="Leave empty if it does not expire" error={errors.expires_at}>
          <Input id="d-exp" name="expires_at" type="date" min={today} className="h-11" aria-describedby="d-exp-msg" />
        </Field>
        <Field
          id="d-cost"
          label={`Cost per ${unit} (฿)`}
          hint={currentCost ? `Optional. Empty: the current ฿${currentCost}` : "Optional"}
          error={errors.unit_cost}
        >
          <Input id="d-cost" name="unit_cost" inputMode="decimal" className="h-11" aria-describedby="d-cost-msg" />
        </Field>
        <p className="text-sm text-muted-foreground">Saved as received today.</p>
        {errors.form && <p className="text-sm text-destructive">{errors.form}</p>}
        {done && <p role="status" className="text-sm font-medium text-primary">{done}</p>}
        <Button type="submit" disabled={pending} className="h-11">
          {pending ? "Adding…" : "Add delivery"}
        </Button>
      </form>
    </Card>
  );
}
