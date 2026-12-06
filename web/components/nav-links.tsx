"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// The page links in the top bar. It runs in the browser only to know which page
// is open, so that link can be highlighted (and marked for screen readers).
const LINKS = [
  { href: "/menu", label: "Menu" },
  { href: "/inventory", label: "Inventory" },
  { href: "/closing", label: "Closing" },
  { href: "/settings", label: "Settings" },
];

export function NavLinks() {
  const pathname = usePathname();
  return (
    <>
      {LINKS.map((link) => {
        const current = pathname === link.href || pathname.startsWith(`${link.href}/`);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={current ? "page" : undefined}
            className={
              "inline-flex min-h-11 items-center rounded-md px-3 text-[15px] " +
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
