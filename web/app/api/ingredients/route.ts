import { requireUser, route } from "@/lib/auth/guard";
import { createIngredient, listIngredients } from "@/lib/queries/ingredients";
import { ingredientCreate } from "@/lib/schemas";
import { todayInBangkok } from "@/lib/time";
import { readBody } from "@/lib/validate";

export const GET = route(async () => {
  const user = await requireUser("viewDashboard");
  return Response.json({ ingredients: await listIngredients(user.businessId, todayInBangkok()) });
});

export const POST = route(async (req) => {
  const user = await requireUser("editInventory");
  const input = await readBody(req, ingredientCreate);
  const ingredient = await createIngredient(user.businessId, user.id, input);
  return Response.json({ ingredient }, { status: 201 });
});
