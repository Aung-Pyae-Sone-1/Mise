import type { Metadata } from "next";
import Link from "next/link";
import { LogoMark } from "@/components/logo";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "About" };

// Public page for anyone, logged in or not, such as a recruiter.
// It is plain text written here: it never reads the database, so it never shows
// real data and loads instantly (Next.js builds it once, ahead of time).

const STEPS = [
  { title: "Track stock", text: "Each delivery is saved with its own expiry date. Staff count the stock every evening." },
  { title: "Upload daily sales", text: "A CSV from the till, checked row by row before anything is saved." },
  { title: "Learn the real recipes", text: "From the stock used and the dishes sold, the app works out how much of each ingredient every dish really takes." },
];

const STACK = [
  { part: "Web app and API", choice: "Next.js and TypeScript" },
  { part: "Database", choice: "PostgreSQL with hand-written SQL, no ORM" },
  { part: "Recipe learning", choice: "Python, FastAPI, non-negative least squares" },
  { part: "Login", choice: "Auth.js; owner and staff roles checked on the server" },
];

export default function AboutPage() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-5">
        <span className="inline-flex items-center gap-2.5 text-xl font-bold tracking-wide">
          <span className="logo-on-page inline-flex">
            <LogoMark size={28} />
          </span>
          Mise
        </span>
        <Link href="/" className={cn(buttonVariants({ variant: "outline" }), "h-11 px-4")}>
          Open the app
        </Link>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-col gap-16 px-6 pt-8 pb-20">
        <section className="flex max-w-3xl flex-col gap-5">
          <p className="text-sm font-semibold tracking-wider text-primary uppercase">
            From mise en place: everything in its place
          </p>
          <h1 className="text-4xl leading-tight font-semibold tracking-tight sm:text-5xl">
            Find out what each dish really uses.
          </h1>
          <p className="text-lg leading-relaxed text-foreground/80">
            Restaurants lose money when portions quietly grow and food expires on the shelf. Recipes say one thing,
            but nobody measures what the kitchen actually uses.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link href="/login" className={cn(buttonVariants(), "h-11 px-5 text-base")}>
              Try the demo
            </Link>
            <a
              href="https://github.com/Aung-Pyae-Sone-1/Mise"
              className={cn(buttonVariants({ variant: "outline" }), "h-11 px-5 text-base")}
            >
              Code on GitHub
            </a>
          </div>
        </section>

        <section className="flex flex-col gap-5">
          <h2 className="text-2xl font-semibold">How it works</h2>
          <ol className="grid gap-4 sm:grid-cols-3">
            {STEPS.map((step, i) => (
              <li key={step.title} className="flex flex-col gap-2 rounded-xl border bg-card p-6">
                <span className="font-bold text-primary">{i + 1}</span>
                <span className="text-lg font-semibold">{step.title}</span>
                <span className="leading-relaxed text-muted-foreground">{step.text}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="flex flex-wrap items-center gap-8 rounded-2xl bg-bar p-8 text-bar-foreground sm:p-10">
          <div className="flex flex-[1_1_22rem] flex-col gap-3">
            <h2 className="text-2xl font-semibold">What it found in the demo bistro</h2>
            <p className="leading-relaxed text-bar-foreground/80">
              Spaghetti Carbonara uses almost 20% more pancetta than its recipe says. Two other dishes were also over
              their recipe. The app found all three from stock counts and sales alone.
            </p>
          </div>
          <dl className="flex flex-[0_1_18rem] flex-col gap-2">
            <div className="flex justify-between gap-4">
              <dt>Recipe</dt>
              <dd className="font-semibold">60 g pancetta</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt>Really used</dt>
              <dd className="font-semibold">about 71 g</dd>
            </div>
          </dl>
        </section>

        <section className="grid gap-8 md:grid-cols-2">
          <div className="flex flex-col gap-4">
            <h2 className="text-2xl font-semibold">Built with</h2>
            <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2">
              {STACK.map((row) => (
                <div key={row.part} className="contents">
                  <dt className="text-muted-foreground">{row.part}</dt>
                  <dd>{row.choice}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="flex h-fit flex-col gap-2 rounded-xl border bg-card p-6">
            <h2 className="font-semibold">About the demo data</h2>
            <p className="leading-relaxed text-muted-foreground">
              All demo data is synthetic: an Italian bistro in Bangkok made up by a script, with prices in baht. No
              real restaurant or customer data is used.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
