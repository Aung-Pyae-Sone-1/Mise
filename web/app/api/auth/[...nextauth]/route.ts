// Auth.js answers every URL under /api/auth/ (sign in, sign out, session, csrf).
import { handlers } from "@/auth";

export const { GET, POST } = handlers;
