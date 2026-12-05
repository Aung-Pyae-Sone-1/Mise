import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { verifyLogin } from "@/lib/auth/verify-login";

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    Credentials({
      credentials: {
        username: { label: "Username" },
        password: { label: "Password", type: "password" },
      },
      authorize: (credentials) => verifyLogin(credentials.username, credentials.password),
    }),
  ],

  // Our own login page, instead of the plain one Auth.js would show.
  pages: { signIn: "/login" },

  // The session is a signed, encrypted cookie (a JWT). It lasts one work day.
  session: { strategy: "jwt", maxAge: 12 * 60 * 60 },

  callbacks: {
    // Auth.js stores the user's id in token.sub. Put it on the session too.
    // We keep ONLY the id here. Role, business and "still active?" are read
    // from the database on every request (step 3), so a change takes effect at once.
    session({ session, token }) {
      if (token.sub) session.user.id = token.sub;
      return session;
    },
  },
});
