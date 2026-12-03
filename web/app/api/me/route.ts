import { requireUser, route } from "@/lib/auth/guard";

// Who am I? The frontend uses this to show the right menus.
// (Showing menus is only for comfort; every other route checks the role itself.)
export const GET = route(async () => {
  const user = await requireUser();
  return Response.json({ user });
});
