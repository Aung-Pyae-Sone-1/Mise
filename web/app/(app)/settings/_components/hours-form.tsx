"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { sendJson } from "@/lib/api-client";

type Hours = { opens_at: string; closes_at: string; closing_window_minutes: number };

// Owner only: opening time, closing time and the closing window. The server
// checks the same rules again (and the database a third time, migration 014).
export function HoursForm({ initial }: { initial: Hours }) {
  const router = useRouter();
  const [hours, setHours] = useState({ ...initial, closing_window_minutes: String(initial.closing_window_minutes) });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState("");
  const [pending, setPending] = useState(false);

  const minutes = Number(hours.closing_window_minutes);
  const windowEnd = /^\d\d:\d\d$/.test(hours.closes_at) && Number.isInteger(minutes) && minutes > 0 ? addMinutes(hours.closes_at, minutes) : null;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDone("");
    const body = { opens_at: hours.opens_at, closes_at: hours.closes_at, closing_window_minutes: minutes };
    if (body.opens_at === initial.opens_at && body.closes_at === initial.closes_at && minutes === initial.closing_window_minutes) {
      return setDone("Nothing changed.");
    }
    // Checked here only to say it in plain words; the server checks the same range.
    if (hours.closing_window_minutes.trim() === "" || !Number.isInteger(minutes) || minutes < 15 || minutes > 180) {
      return setErrors({ closing_window_minutes: "must be a whole number from 15 to 180" });
    }
    setPending(true);
    setErrors({});
    const result = await sendJson<{ hours: Hours }>("PUT", "/api/settings/hours", body);
    setPending(false);
    if (!result.ok) return setErrors({ ...result.fields, form: Object.keys(result.fields).length ? "" : result.error });
    setDone("Saved.");
    router.refresh(); // the closing card, reminder and business day read the new hours
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-wrap gap-4">
        <Field id="h-opens" label="Opens at" error={errors.opens_at}>
          <Input id="h-opens" type="time" step={60} required value={hours.opens_at} onChange={(e) => setHours({ ...hours, opens_at: e.target.value })} className="h-11 w-36" aria-describedby="h-opens-msg" />
        </Field>
        <Field id="h-closes" label="Closes at" hint="Can be after midnight" error={errors.closes_at}>
          <Input id="h-closes" type="time" step={60} required value={hours.closes_at} onChange={(e) => setHours({ ...hours, closes_at: e.target.value })} className="h-11 w-36" aria-describedby="h-closes-msg" />
        </Field>
        <Field id="h-window" label="Closing window (minutes)" hint="15 to 180" error={errors.closing_window_minutes}>
          <Input id="h-window" type="number" min={15} max={180} step={5} required value={hours.closing_window_minutes} onChange={(e) => setHours({ ...hours, closing_window_minutes: e.target.value })} className="h-11 w-36" aria-describedby="h-window-msg" />
        </Field>
      </div>
      {windowEnd && (
        <p className="text-sm text-muted-foreground">
          Staff get the closing reminder from {hours.closes_at} to {windowEnd}. The business day ends at midnight, or at the end of the
          closing window if that is later.
        </p>
      )}
      {errors.form && <p className="text-sm text-destructive">{errors.form}</p>}
      {done && <p role="status" className="text-sm font-medium text-primary">{done}</p>}
      <div>
        <Button type="submit" disabled={pending} className="h-11">
          {pending ? "Saving…" : "Save hours"}
        </Button>
      </div>
    </form>
  );
}

// "22:30" + 90 minutes -> "00:00", going past midnight like a clock does.
function addMinutes(clock: string, add: number) {
  const total = (Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5)) + add) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
