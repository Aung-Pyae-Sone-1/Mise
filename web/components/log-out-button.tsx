"use client";

import { useState } from "react";
import { signOut } from "next-auth/react";

// Auth.js's own sign-out route deletes the login cookie; then the browser loads
// "You have been logged out" fresh, so nothing from the old session stays on screen.
export function LogOutButton() {
  const [pending, setPending] = useState(false);
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        setPending(true);
        void signOut({ redirectTo: "/logged-out" });
      }}
      className="inline-flex min-h-11 items-center rounded-md px-2 text-sm text-bar-foreground/75 hover:text-bar-foreground focus-visible:ring-2 focus-visible:ring-bar-foreground/60 focus-visible:outline-none disabled:opacity-60"
    >
      {pending ? "Logging out…" : "Log out"}
    </button>
  );
}
