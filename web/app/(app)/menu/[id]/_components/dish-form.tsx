"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { sendJson } from "@/lib/api-client";

type Initial = { name: string; price: string; active: boolean };

// Owner only: name, price, and whether the dish is on the menu. Only changed
// fields are sent. A new price never changes old sales: each sale keeps the
// price it was sold at.
export function DishForm({ dishId, initial }: { dishId: number; initial: Initial }) {
  const router = useRouter();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const price = String(form.get("price") ?? "").trim();
    const active = form.get("active") === "on";
    setDone("");

    const body: Record<string, string | boolean> = {};
    if (name !== initial.name) body.name = name;
    if (Number(price) !== Number(initial.price) || price === "") body.price = price; // "420" and "420.00" are the same price
    if (active !== initial.active) body.active = active;
    if (Object.keys(body).length === 0) return setDone("Nothing changed.");

    setPending(true);
    setErrors({});
    const result = await sendJson("PATCH", `/api/menu-items/${dishId}`, body);
    setPending(false);
    if (!result.ok) return setErrors(result.status === 409 ? { name: result.error } : { ...result.fields, form: result.error });
    setDone("Saved.");
    router.refresh();
  }

  return (
    <Card className="gap-4 px-5 py-5">
      <h2 className="text-lg font-semibold">Dish details</h2>
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field id="m-name" label="Name" error={errors.name}>
          <Input id="m-name" name="name" defaultValue={initial.name} maxLength={100} className="h-11" aria-describedby="m-name-msg" />
        </Field>
        <Field id="m-price" label="Price (฿)" hint="Old sales keep the price they were sold at" error={errors.price}>
          <Input id="m-price" name="price" defaultValue={initial.price} inputMode="decimal" className="h-11" aria-describedby="m-price-msg" />
        </Field>
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" name="active" defaultChecked={initial.active} className="size-4 accent-primary" />
          On the menu
        </label>
        {errors.form && <p className="text-sm text-destructive">{errors.form}</p>}
        {done && <p role="status" className="text-sm font-medium text-primary">{done}</p>}
        <Button type="submit" variant="outline" disabled={pending} className="h-11">
          {pending ? "Saving…" : "Save details"}
        </Button>
      </form>
    </Card>
  );
}
