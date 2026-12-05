import { DatabaseError } from "pg";
import { auth } from "@/auth";
import { authorize, HttpError } from "@/lib/auth/authorize";
import type { Action } from "@/lib/auth/permissions";
import { findActiveUserById, type ActiveUser } from "@/lib/queries/users";

export { HttpError };

// Who is calling? The cookie only proves WHO; whether the user is still active,
// their role and their business come from the database, on every request.
// Used by API routes (requireUser below) and by pages (lib/auth/page-guard.ts).
export async function currentUser(): Promise<ActiveUser | null> {
  const session = await auth();
  const id = Number(session?.user?.id);
  return Number.isSafeInteger(id) && id > 0 ? await findActiveUserById(id) : null;
}

// Every API route starts with this. Without an action: any logged-in, active user.
export async function requireUser(action?: Action): Promise<ActiveUser> {
  return authorize(await currentUser(), action);
}

// Database rules that the user can break with normal input become clear answers.
// Their codes: https://www.postgresql.org/docs/16/errcodes-appendix.html
function fromDatabase(err: DatabaseError): HttpError | null {
  if (err.code === "23505") return new HttpError(409, "That name is already used");
  if (err.code === "23514") return new HttpError(400, "A value breaks a rule (for example minimum above maximum)");
  return null;
}

type Handler<C> = (req: Request, ctx: C) => Promise<Response>;

// Wraps a route handler: HttpError becomes {error} with its status, anything else
// becomes a plain 500. The real error goes to the server log, never to the browser.
export function route<C>(handler: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    try {
      return await handler(req, ctx);
    } catch (caught) {
      const err = caught instanceof DatabaseError ? (fromDatabase(caught) ?? caught) : caught;
      if (err instanceof HttpError) {
        const body = err.details === undefined ? { error: err.message } : { error: err.message, details: err.details };
        return Response.json(body, { status: err.status });
      }
      console.error(`${req.method} ${new URL(req.url).pathname} failed:`, err);
      return Response.json({ error: "Something went wrong" }, { status: 500 });
    }
  };
}
