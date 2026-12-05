import { requirePageUser } from "@/lib/auth/page-guard";
import { currentBusinessDay } from "@/lib/queries/business";
import { formatBusinessDay } from "@/lib/format";

// Home page "/". It grows into the full home page (alerts, closing card, big
// buttons) in a later commit; for now it greets the user.
export const instant = false;

export default async function HomePage() {
  const user = await requirePageUser();
  const day = await currentBusinessDay(user.businessId);
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-6 py-10">
      <h1 className="text-3xl font-semibold tracking-tight">Hello, {user.name}</h1>
      <p className="text-muted-foreground">Business day: {formatBusinessDay(day)}</p>
    </main>
  );
}
