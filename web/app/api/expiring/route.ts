import { requireUser, route } from "@/lib/auth/guard";
import { listExpiringBatches } from "@/lib/queries/batches";
import { currentBusinessDay } from "@/lib/queries/business";

// The 7-day expiry list, for owner and staff (staff usually use the food first).
export const GET = route(async () => {
  const user = await requireUser("viewDashboard");
  const today = await currentBusinessDay(user.businessId);
  return Response.json({ business_day: today, batches: await listExpiringBatches(user.businessId, today) });
});
