import { can, type Action } from "@/lib/auth/permissions";
import type { ActiveUser } from "@/lib/queries/users";

// An error that already knows its HTTP status. Routes throw it; route() in
// guard.ts turns it into a JSON response. details is safe to show the user.
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

// The decision itself, with no Next.js or Auth.js in it, so it is easy to test.
// 401 = we do not know who you are. 403 = we know, and you may not.
export function authorize(user: ActiveUser | null, action?: Action): ActiveUser {
  if (!user) throw new HttpError(401, "Not logged in");
  if (action && !can(user.role, action)) throw new HttpError(403, "Not allowed");
  return user;
}
