import { formatExpiresIn, formatShortDate } from "@/lib/format";
import { expiryLevel } from "@/lib/levels";

// "8 Dec, expires in 3 days", coloured by the plan's rule: 0-2 days red,
// 3-5 orange, later plain. The words carry the meaning; colour only helps.
export function ExpiryBadge({ date, daysLeft }: { date: string; daysLeft: number }) {
  const level = expiryLevel(daysLeft);
  const text = `${formatShortDate(date)}, ${formatExpiresIn(daysLeft)}`;
  if (level === "later") return <span>{text}</span>;
  const colour = level === "urgent" ? "bg-destructive/10 text-destructive" : "bg-warning text-warning-foreground";
  return <span className={`rounded-full px-2.5 py-0.5 text-sm font-medium whitespace-nowrap ${colour}`}>{text}</span>;
}
