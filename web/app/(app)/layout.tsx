import { ClosingReminder } from "@/components/closing-reminder";
import { TopBar } from "@/components/top-bar";
import { requirePageUser } from "@/lib/auth/page-guard";
import { getUnitChoice } from "@/lib/unit-choice";

// Every page inside (app)/ needs a login. This layout checks it once per page load
// and draws the top bar. Each page ALSO calls requirePageUser() itself, because a
// layout is not always re-run when you move between pages; the page check is the
// one that protects the page's data.
//
// instant = false: these pages are made fresh for each visitor on every request,
// and the check finishes before anything is sent. A logged-out visitor gets a
// plain redirect to /login and never sees part of a page.
export const instant = false;

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requirePageUser();
  const units = await getUnitChoice();
  return (
    <>
      <TopBar user={user} units={units} />
      {/* Popup and banner during the closing window; it asks the server itself. */}
      <ClosingReminder />
      <div className="flex flex-1 flex-col">{children}</div>
    </>
  );
}
