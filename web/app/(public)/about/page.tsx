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

const FEATURES = [
  {
    title: "Alerts",
    text: "Batches that expire soon, ingredients below their minimum, and stock that will run out in the next 3 days.",
  },
  {
    title: "Forecast",
    text: "Expected sales for the coming days, from the same weekday in past weeks and Thai public holidays.",
  },
  {
    title: "Cost and margin",
    text: "The real cost of each dish, from what the kitchen really uses, not only what the recipe says.",
  },
  {
    title: "Waste report",
    text: "Food thrown away or lost, and use above the recipes, in grams and baht.",
  },
  {
    title: "AI sales summaries",
    text: "Claude writes a short summary of each day, week or month. The numbers come from SQL, and every number is checked.",
  },
  {
    title: "Owner and staff",
    text: "Two roles, checked on the server for every request. Staff never see money.",
  },
];

const STACK = [
  { part: "Web app and API", choice: "Next.js and TypeScript" },
  { part: "Pages", choice: "Tailwind CSS, shadcn/ui, Recharts" },
  { part: "Database", choice: "PostgreSQL with hand-written SQL, no ORM" },
  { part: "Recipe learning and forecast", choice: "Python, FastAPI, non-negative least squares" },
  { part: "AI summaries", choice: "Claude API" },
  { part: "Login", choice: "Auth.js; owner and staff roles checked on the server" },
  { part: "Hosting", choice: "Docker on Google Cloud Run, Neon Postgres" },
  { part: "CI/CD", choice: "GitHub Actions, deploys without stored keys" },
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

      <main className="mx-auto flex w-full max-w-5xl flex-col gap-20 px-6 pt-10 pb-24">
        <section className="flex max-w-3xl flex-col gap-5">
          <p className="text-sm font-semibold tracking-wider text-primary uppercase">
            From mise en place: everything in its place
          </p>
          <h1 className="text-4xl leading-tight font-semibold tracking-tight sm:text-5xl">
            Find the money your kitchen quietly loses, dish by dish.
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

        <section className="flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h2 className="text-2xl font-semibold">How it works</h2>
            <p className="max-w-2xl leading-relaxed text-muted-foreground">
              No new hardware and no extra work: Mise learns from the stock counts and sales a restaurant already keeps.
            </p>
          </div>
          <ol className="grid gap-4 sm:grid-cols-3">
            {STEPS.map((step, i) => (
              <li key={step.title} className="flex flex-col gap-2 rounded-xl border bg-card p-6">
                <span className="text-3xl font-semibold text-primary tabular-nums">{String(i + 1).padStart(2, "0")}</span>
                <span className="text-lg font-semibold">{step.title}</span>
                <span className="leading-relaxed text-muted-foreground">{step.text}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h2 className="text-2xl font-semibold">What it does</h2>
            <p className="max-w-2xl leading-relaxed text-muted-foreground">
              Everything an owner and the kitchen staff need for the day, on one screen each.
            </p>
          </div>
          <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => (
              <li key={feature.title} className="flex flex-col gap-1.5 border-l-2 border-primary/40 pl-5">
                <span className="text-lg font-semibold">{feature.title}</span>
                <span className="leading-relaxed text-muted-foreground">{feature.text}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="flex flex-wrap items-center gap-8 rounded-2xl bg-bar p-8 text-bar-foreground sm:p-10">
          <div className="flex flex-[1_1_22rem] flex-col gap-3">
            <h2 className="text-2xl font-semibold">What it found in the demo bistro</h2>
            <p className="leading-relaxed text-bar-foreground/80">
              Spaghetti Carbonara uses almost 20% more pancetta than its recipe says. Two other dishes were also over
              their recipe. The app found all three from stock counts and sales alone.
            </p>
          </div>
          <div className="flex flex-[0_1_22rem] flex-col gap-3">
            <p className="text-sm font-semibold tracking-wider text-bar-foreground/70 uppercase">
              Pancetta per Carbonara
            </p>
            <dl className="flex items-end gap-6">
              <div className="flex flex-col gap-1">
                <dt className="text-sm text-bar-foreground/70">Recipe</dt>
                <dd className="text-4xl font-semibold tabular-nums sm:text-5xl">60 g</dd>
              </div>
              <span aria-hidden className="pb-2 text-2xl text-bar-foreground/50">
                →
              </span>
              <div className="flex flex-col gap-1">
                <dt className="text-sm text-bar-foreground/70">Really used</dt>
                <dd className="text-4xl font-semibold text-primary tabular-nums sm:text-5xl">71 g</dd>
              </div>
            </dl>
          </div>
        </section>

        <section className="grid items-start gap-10 md:grid-cols-2">
          <div className="flex flex-col gap-4">
            <h2 className="text-2xl font-semibold">Built with</h2>
            <dl className="flex flex-col divide-y">
              {STACK.map((row) => (
                <div key={row.part} className="flex flex-col gap-0.5 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:gap-4">
                  <dt className="text-muted-foreground sm:w-44 sm:shrink-0">{row.part}</dt>
                  <dd>{row.choice}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-3 rounded-xl border bg-card p-6">
              <h2 className="text-xl font-semibold">How it runs</h2>
              <p className="leading-relaxed text-muted-foreground">
                The web app and the machine-learning service each run in their own Docker image on Google Cloud Run in
                Singapore, next to a Neon Postgres database.
              </p>
              <p className="leading-relaxed text-muted-foreground">
                The machine-learning service is private: only the web app can call it.
              </p>
              <p className="leading-relaxed text-muted-foreground">
                Every change is tested by GitHub Actions, and a new version goes live only after it passes its checks.
              </p>
            </div>
            <div className="flex flex-col gap-3 rounded-xl border bg-card p-6">
              <h2 className="text-xl font-semibold">About the demo data</h2>
              <p className="leading-relaxed text-muted-foreground">
                All demo data is synthetic: an Italian bistro in Bangkok made up by a script, with prices in baht. No
                real restaurant or customer data is used.
              </p>
              <p className="leading-relaxed text-muted-foreground">
                It is rebuilt every night, so dates and alerts stay current and any changes are undone.
              </p>
            </div>
          </div>
        </section>

        <section className="flex flex-wrap items-center justify-between gap-6 border-t pt-12">
          <div className="flex max-w-xl flex-col gap-2">
            <h2 className="text-2xl font-semibold">See it with the demo bistro</h2>
            <p className="leading-relaxed text-muted-foreground">
              Log in as the owner or as a member of staff. The demo logins are on the login page.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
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
      </main>
    </div>
  );
}
