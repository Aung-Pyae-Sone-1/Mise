import type { Metadata } from "next";
import { Card } from "@/components/ui/card";
import { requirePageUser } from "@/lib/auth/page-guard";
import { can } from "@/lib/auth/permissions";
import { getHours } from "@/lib/queries/business";
import { getAppearance } from "@/lib/theme-choice";
import { HoursForm } from "./_components/hours-form";
import { AppearanceSettings } from "./_components/appearance-settings";

export const metadata: Metadata = { title: "Settings" };
export const instant = false;

// /settings: open to everyone. Opening hours first: the owner edits them, staff
// see them read only (the API refuses a staff change anyway: editSettings is
// owner only). Then Appearance, each person's own choice, saved in their browser.
export default async function SettingsPage() {
  const user = await requirePageUser("viewDashboard");
  const [hours, appearance] = await Promise.all([getHours(user.businessId), getAppearance()]);
  const canEdit = can(user.role, "editSettings");

  return (
    // A narrow column in the middle: these are short forms, and on a wide screen
    // a full-width page would leave them stuck on the left.
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-8">
      <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>

      <Card className="gap-4 px-6 py-6">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-semibold">Opening hours</h2>
          <p className="text-muted-foreground">
            The same hours every day. The closing window starts at closing time: that is when staff upload the sales and count the
            stock.
          </p>
        </div>
        {canEdit ? (
          <HoursForm initial={hours} />
        ) : (
          <>
            <dl className="flex flex-wrap gap-x-10 gap-y-2">
              <Fact label="Opens at" value={hours.opens_at} />
              <Fact label="Closes at" value={hours.closes_at} />
              <Fact label="Closing window" value={`${hours.closing_window_minutes} minutes`} />
            </dl>
            <p className="text-sm text-muted-foreground">Only the owner can change the opening hours.</p>
          </>
        )}
      </Card>

      <Card className="gap-4 px-6 py-6">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-semibold">Appearance</h2>
          <p className="text-muted-foreground">Colours, text size and font. Each choice applies at once.</p>
        </div>
        <AppearanceSettings current={appearance} />
      </Card>
    </main>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
