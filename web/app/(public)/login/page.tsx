import type { Metadata } from "next";
import { LoginForm } from "./_components/login-form";

export const metadata: Metadata = { title: "Log in to Mise" };

// The page itself is static: it reads no cookie and no data, so it loads at once.
// Only the form inside runs in the browser.
export default function LoginPage() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-5xl items-center px-6 py-5">
        <span className="text-xl font-bold tracking-wide">Mise</span>
      </header>
      <main className="flex flex-1 justify-center px-6 pt-12 pb-16">
        <LoginForm />
      </main>
    </div>
  );
}
