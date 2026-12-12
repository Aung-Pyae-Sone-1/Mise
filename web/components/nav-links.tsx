"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// The page links in the top bar. It runs in the browser only to know which page
// is open, so that link can be highlighted (and marked for screen readers).
// "Reports" is only for users who may see money (the owner). Hiding the link is
// not the security: /reports itself sends anyone else to the home page.
const LINKS = [
  { href: "/menu", label: "Menu" },
  { href: "/inventory", label: "Inventory" },
  { href: "/closing", label: "Closing" },
  { href: "/reports", label: "Reports", reportsOnly: true },
  { href: "/settings", label: "Settings" },
];

export function NavLinks({ showReports }: { showReports: boolean }) {
  const pathname = usePathname();
  return (
    <>
      {LINKS.filter((link) => showReports || !link.reportsOnly).map((link) => {
        const current = pathname === link.href || pathname.startsWith(`${link.href}/`);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={current ? "page" : undefined}
            className={
              "inline-flex min-h-11 items-center rounded-md px-3 text-[0.9375rem] " +
              (current ? "bg-bar-foreground/15 font-semibold text-bar-foreground" : "text-bar-foreground/75 hover:text-bar-foreground")
            }
          >
            {link.label}
          </Link>
        );
      })}
    </>
  );
}
