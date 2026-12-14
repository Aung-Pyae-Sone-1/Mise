import type { Metadata } from "next";
import Link from "next/link";
import { LogoMark } from "@/components/logo";
import { LoginForm } from "./_components/login-form";
import { WakeMl } from "./_components/wake-ml";

export const metadata: Metadata = { title: "Log in" };

// The page itself is static: it reads no cookie and no data, so it loads at once.
// Only the form inside runs in the browser.
export default function LoginPage() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-5xl items-center px-6 py-5">
        <span className="inline-flex items-center gap-2.5 text-xl font-bold tracking-wide">
          <span className="logo-on-page inline-flex">
            <LogoMark size={28} />
          </span>
          Mise
        </span>
        <Link href="/about" className="ml-auto inline-flex min-h-11 items-center text-[0.9375rem] text-primary hover:underline">
          What is Mise?
        </Link>
      </header>
      <main className="flex flex-1 justify-center px-6 pt-12 pb-16">
        <LoginForm />
        <WakeMl />
      </main>
    </div>
  );
}
