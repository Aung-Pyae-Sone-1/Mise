"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { reminderView, type ReminderStatus } from "@/lib/closing-reminder";

// The closing popup and banner, on every logged-in page. It asks the server for
// the closing status when a page opens and then once a minute, so the popup
// appears when the window opens even if nobody clicks anything.
// It only reminds: nothing is blocked, and "Later" always works.

const SEEN_KEY = "mise_closing_popup_seen"; // the business day the popup was last shown
const EVERY_MINUTE = 60_000;

// Browser storage can be missing or blocked (private mode); then the popup may
// simply show again, which is harmless.
function readSeen(): string | null {
  try {
    return window.localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}
function saveSeen(day: string) {
  try {
    window.localStorage.setItem(SEEN_KEY, day);
  } catch {}
}

export function ClosingReminder() {
  const pathname = usePathname();
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<{ status: ReminderStatus; seen: string | null } | null>(null);

  // Ask again on every page change (so the banner disappears right after the
  // last job), every minute, and when the tab comes back into view.
  useEffect(() => {
    let stopped = false;
    async function load() {
      if (document.visibilityState === "hidden") return;
      try {
        const res = await fetch("/api/closing-status", { cache: "no-store" });
        if (!res.ok) return; // logged out or a server problem: show nothing rather than guess
        const { status } = (await res.json()) as { status: ReminderStatus };
        if (!stopped) setState({ status, seen: readSeen() });
      } catch {
        // offline: try again next minute
      }
    }
    void load();
    const timer = setInterval(load, EVERY_MINUTE);
    const onVisible = () => void load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [pathname]);

  const view = state ? reminderView(state.status, { pathname, popupSeenOn: state.seen }) : null;

  // <dialog> with showModal(): the browser keeps keyboard focus inside it and
  // closes it with Esc. Any way of closing counts as "seen today".
  useEffect(() => {
    const box = dialog.current;
    if (view?.popup && box && !box.open) box.showModal();
  }, [view?.popup]);

  function markSeen() {
    if (!state) return;
    saveSeen(state.status.business_day);
    setState({ ...state, seen: state.status.business_day });
  }

  if (!view) return null;
  return (
    <>
      {view.banner && (
        <div role="status" className="border-b border-warning-border bg-warning-soft text-warning-foreground">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-6 py-2.5">
            <p className="flex-1">
              <span className="font-semibold">{view.message}</span> {view.jobs}
            </p>
            <Link href={view.next} className="inline-flex min-h-11 items-center rounded-lg border border-warning-border px-3 font-medium hover:bg-warning">
              Go to closing
            </Link>
          </div>
        </div>
      )}

      {view.popup && (
        <dialog
          ref={dialog}
          onClose={markSeen}
          aria-labelledby="closing-popup-title"
          className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-xl border bg-card p-6 text-card-foreground shadow-xl backdrop:bg-black/50"
        >
          <h2 id="closing-popup-title" className="text-xl font-semibold">
            Time to close
          </h2>
          <p className="mt-2">Upload today&apos;s sales and count the stock.</p>
          <p className="mt-1 text-sm text-muted-foreground">{view.jobs}</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => {
                dialog.current?.close(); // fires onClose: seen for today
                router.push(view.next);
              }}
              className="inline-flex h-11 items-center rounded-lg bg-primary px-4 font-medium text-primary-foreground hover:bg-primary/90"
            >
              Go to closing
            </button>
            <button type="button" onClick={() => dialog.current?.close()} className="inline-flex h-11 items-center rounded-lg border px-4 hover:bg-muted">
              Later
            </button>
          </div>
        </dialog>
      )}
    </>
  );
}
