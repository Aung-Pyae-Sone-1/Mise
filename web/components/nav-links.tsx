"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// The page links in the top bar. It runs in the browser only to know which page
// is open, so that link can be highlighted (and marked for screen readers).
// Settings is added when that page is built.
const LINKS = [
  { href: "/menu", label: "Menu" },
  { href: "/inventory", label: "Inventory" },
  { href: "/closing", label: "Closing" },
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
              (current ? "bg-background/15 font-semibold text-background" : "text-background/75 hover:text-background")
            }
          >
            {link.label}
          </Link>
        );
      })}
    </>
  );
}
