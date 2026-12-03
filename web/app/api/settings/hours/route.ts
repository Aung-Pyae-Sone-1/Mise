import { requireUser, route } from "@/lib/auth/guard";
import { getHours, setHours } from "@/lib/queries/business";
import { hoursUpdate } from "@/lib/schemas";
import { readBody } from "@/lib/validate";

// Everyone may read the hours: staff screens need them for the closing reminder.
export const GET = route(async () => {
  const user = await requireUser("viewDashboard");
  return Response.json({ hours: await getHours(user.businessId) });
});

export const PUT = route(async (req) => {
  const user = await requireUser("editSettings");
  const hours = await readBody(req, hoursUpdate);
  return Response.json({ hours: await setHours(user.businessId, hours) });
});
