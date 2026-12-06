"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { sendJson } from "@/lib/api-client";

// Owner only (the page shows it only to the owner; the API refuses staff anyway).
// After adding, the dish's page opens, to type in its recipe.
export function AddDishForm() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  if (!open) {
    return (
      <Button type="button" className="h-11 px-4" onClick={() => setOpen(true)}>
        Add dish
      </Button>
    );
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setErrors({});
    const result = await sendJson<{ menuItem: { id: number } }>("POST", "/api/menu-items", {
      name: String(form.get("name") ?? "").trim(),
      price: String(form.get("price") ?? "").trim(),
    });
    setPending(false);
    if (result.ok) return router.push(`/menu/${result.data.menuItem.id}`);
    if (result.status === 409) return setErrors({ name: result.error });
    setErrors({ ...result.fields, form: result.error });
  }

  return (
    <Card className="basis-full gap-4 px-6 py-5">
      <h2 className="text-lg font-semibold">Add dish</h2>
      <form onSubmit={onSubmit} className="grid gap-4 md:grid-cols-[2fr_1fr_auto]" noValidate>
        <Field id="dish-name" label="Name" error={errors.name}>
          <Input id="dish-name" name="name" required maxLength={100} className="h-11" aria-describedby="dish-name-msg" />
        </Field>
        <Field id="dish-price" label="Price (฿)" hint="For example 420 or 189.50" error={errors.price}>
          <Input id="dish-price" name="price" inputMode="decimal" required className="h-11" aria-describedby="dish-price-msg" />
        </Field>
        <div className="flex items-start gap-3 md:pt-6">
          <Button type="submit" disabled={pending} className="h-11 px-5">
            {pending ? "Adding…" : "Add"}
          </Button>
          <Button type="button" variant="outline" className="h-11 px-5" onClick={() => setOpen(false)}>
            Cancel
          </Button>
        </div>
        {errors.form && <p className="text-sm text-destructive md:col-span-3">{errors.form}</p>}
      </form>
    </Card>
  );
}
