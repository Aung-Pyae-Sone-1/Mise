import { requireUser, route } from "@/lib/auth/guard";
import { getClosingStatus } from "@/lib/queries/business";

// Asked by every screen about once a minute (phase 4).
export const GET = route(async () => {
  const user = await requireUser("viewDashboard");
  return Response.json({ status: await getClosingStatus(user.businessId) });
});
