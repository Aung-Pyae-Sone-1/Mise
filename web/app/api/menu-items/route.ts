import { requireUser, route } from "@/lib/auth/guard";
import { createMenuItem, listMenuItems } from "@/lib/queries/menu";
import { menuItemCreate } from "@/lib/schemas";
import { readBody } from "@/lib/validate";

export const GET = route(async () => {
  const user = await requireUser("viewDashboard");
  return Response.json({ menuItems: await listMenuItems(user.businessId) });
});

export const POST = route(async (req) => {
  const user = await requireUser("editMenu");
  const input = await readBody(req, menuItemCreate);
  return Response.json({ menuItem: await createMenuItem(user.businessId, input) }, { status: 201 });
});
