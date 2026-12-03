import { auth } from "@/auth";
import { authorize, HttpError } from "@/lib/auth/authorize";
import type { Action } from "@/lib/auth/permissions";
import { findActiveUserById, type ActiveUser } from "@/lib/queries/users";

export { HttpError };

// Every API route starts with this. Without an action: any logged-in, active user.
export async function requireUser(action?: Action): Promise<ActiveUser> {
  const session = await auth();
  const id = Number(session?.user?.id);
  const user = Number.isSafeInteger(id) && id > 0 ? await findActiveUserById(id) : null;
  return authorize(user, action);
}

type Handler<C> = (req: Request, ctx: C) => Promise<Response>;

// Wraps a route handler: HttpError becomes {error} with its status, anything else
// becomes a plain 500. The real error goes to the server log, never to the browser.
export function route<C>(handler: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    try {
      return await handler(req, ctx);
    } catch (err) {
      if (err instanceof HttpError) {
        return Response.json({ error: err.message }, { status: err.status });
      }
      console.error(`${req.method} ${new URL(req.url).pathname} failed:`, err);
      return Response.json({ error: "Something went wrong" }, { status: 500 });
    }
  };
}
