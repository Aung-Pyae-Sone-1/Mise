"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { sendJson } from "@/lib/api-client";
import { toStoredAmount, unitLabel, type Unit, type UnitChoice } from "@/lib/units";

type Option = { id: number; name: string; unit: Unit };

// Owner only: add an ingredient to this dish's recipe, amount per serving.
export function AddRecipeLine({ dishId, ingredients, units }: { dishId: number; ingredients: Option[]; units: UnitChoice }) {
  const router = useRouter();
  const [chosen, setChosen] = useState<Option | undefined>(ingredients[0]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!chosen) return;
    const formElement = event.currentTarget;
    const amount = toStoredAmount(String(new FormData(formElement).get("qty") ?? ""), chosen.unit, units);
    if (!amount.ok) return setErrors({ qty: `Amount ${amount.error}` });
    setPending(true);
    setErrors({});
    const result = await sendJson("PUT", `/api/menu-items/${dishId}/recipe/${chosen.id}`, { manual_qty: amount.value });
    setPending(false);
    if (!result.ok) return setErrors(result.fields.manual_qty ? { qty: `Amount ${result.fields.manual_qty}` } : { form: result.error });
    formElement.reset();
    router.refresh(); // the ingredient leaves this list and appears in the recipe
  }

  return (
    <Card className="gap-4 px-5 py-5">
      <h2 className="text-lg font-semibold">Add an ingredient</h2>
      {ingredients.length === 0 || !chosen ? (
        <p className="text-muted-foreground">Every ingredient is already in this recipe.</p>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
          <Field id="r-ing" label="Ingredient">
            <select
              id="r-ing"
              value={chosen.id}
              onChange={(e) => setChosen(ingredients.find((i) => i.id === Number(e.target.value)))}
              className="h-11 rounded-lg border border-input bg-card px-2.5"
            >
              {ingredients.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>
          </Field>
          <Field id="r-qty" label={`Amount per serving (${unitLabel(chosen.unit, units)})`} error={errors.qty}>
            <Input id="r-qty" name="qty" inputMode="decimal" required className="h-11" aria-describedby="r-qty-msg" />
          </Field>
          {errors.form && <p className="text-sm text-destructive">{errors.form}</p>}
          <Button type="submit" disabled={pending} className="h-11">
            {pending ? "Adding…" : "Add to recipe"}
          </Button>
        </form>
      )}
    </Card>
  );
}
