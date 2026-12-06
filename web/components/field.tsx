import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";

// One form field: label, the input, then an optional hint or an error.
// aria-describedby on the input (set by the caller to `${id}-msg`) lets screen
// readers read the hint or error together with the field.
export function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p id={`${id}-msg`} className="text-sm text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-msg`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
