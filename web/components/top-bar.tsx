import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { LogOutButton } from "@/components/log-out-button";
import { UnitSwitch } from "@/components/unit-switch";
import type { ActiveUser } from "@/lib/queries/users";
import type { UnitChoice } from "@/lib/units";

// The bar on every logged-in page. It only SHOWS who is logged in; the checks
// themselves happen in requirePageUser() and in every API route.
// Links to Menu, Inventory, Closing and Settings are added as those pages are built.
export function TopBar({ user, units }: { user: ActiveUser; units: UnitChoice }) {
  return (
    <header className="bg-foreground text-background">
      <nav aria-label="Main" className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center gap-2 px-6">
        <Link href="/" className="mr-3 py-2 text-xl font-bold tracking-wide text-background">
          Mise
        </Link>
        <Link href="/about" className="inline-flex min-h-11 items-center rounded-md px-3 text-[15px] text-background/75 hover:text-background">
          About
        </Link>
        <div className="flex-1" />
        <div className="flex flex-wrap items-center gap-3">
          <UnitSwitch current={units} />
          <span className="text-sm">{user.name}</span>
          <Badge>{user.role === "owner" ? "Owner" : "Staff"}</Badge>
          <LogOutButton />
        </div>
      </nav>
    </header>
  );
}
