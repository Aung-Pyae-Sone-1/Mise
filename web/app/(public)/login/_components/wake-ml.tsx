"use client";

import { useEffect } from "react";

// Opening the login page wakes the ML service in the background (see
// app/api/ml/wake/route.ts), so the first forecast after logging in does not
// time out while the service starts. Nothing is shown and nothing waits for it.
// keepalive: the call carries on when the page changes to home after logging in.
export function WakeMl() {
  useEffect(() => {
    fetch("/api/ml/wake", { method: "POST", keepalive: true }).catch(() => {});
  }, []);
  return null;
}
