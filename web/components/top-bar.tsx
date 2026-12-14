import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { LogoMark } from "@/components/logo";
import { LogOutButton } from "@/components/log-out-button";
import { NavLinks } from "@/components/nav-links";
import { UnitSwitch } from "@/components/unit-switch";
import { can } from "@/lib/auth/permissions";
import type { ActiveUser } from "@/lib/queries/users";
import type { UnitChoice } from "@/lib/units";

// The bar on every logged-in page. It only SHOWS who is logged in; the checks
// themselves happen in requirePageUser() and in every API route.
export function TopBar({ user, units }: { user: ActiveUser; units: UnitChoice }) {
  return (
    // sticky: the bar stays at the top of the screen while the page scrolls under it.
    // z-40 keeps it above the page content (the closing popup is a <dialog>, which
    // the browser always draws on top of everything, so it still covers the bar).
    <header className="top-bar sticky top-0 z-40 bg-bar text-bar-foreground">
      <nav aria-label="Main" className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center gap-2 px-6">
        <Link href="/" className="logo-on-bar mr-3 inline-flex items-center gap-2.5 py-2 text-xl font-bold tracking-wide text-bar-foreground">
          <LogoMark size={26} />
          Mise
        </Link>
        <NavLinks showReports={can(user.role, "viewReports")} />
        <Link href="/about" className="inline-flex min-h-11 items-center rounded-md px-3 text-[0.9375rem] text-bar-foreground/75 hover:text-bar-foreground">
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
