import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Logged out" };

// Shown after "Log out", and when a login has ended (for example the owner
// switched the account off). Static: it reads no cookie and no data.
export default function LoggedOutPage() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-5xl items-center px-6 py-5">
        <span className="text-xl font-bold tracking-wide">Mise</span>
      </header>
      <main className="flex flex-1 justify-center px-6 pt-16 pb-16">
        <div className="flex h-fit w-full max-w-sm flex-col gap-3 text-center">
          <h1 className="text-2xl font-semibold">You have been logged out</h1>
          <p className="text-muted-foreground">To keep working, log in again.</p>
          <Link href="/login" className="mx-auto inline-flex min-h-11 items-center text-sm text-primary hover:underline">
            Log in
          </Link>
        </div>
      </main>
    </div>
  );
}
