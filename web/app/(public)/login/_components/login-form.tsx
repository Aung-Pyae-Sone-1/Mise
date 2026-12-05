"use client";

import { useState, type FormEvent } from "react";
import { signIn } from "next-auth/react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// The server answers every refused login the same way (wrong password, unknown
// name, disabled or blocked), so the page shows one message for all of them.
const WRONG = "Wrong username or password";

export function LoginForm() {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); // we send the form ourselves, without reloading the page
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      // Auth.js's own login route checks the password; redirect: false lets us
      // show the error here instead of being sent to Auth.js's error page.
      const result = await signIn("credentials", {
        username: form.get("username"),
        password: form.get("password"),
        redirect: false,
      });
      if (result?.ok && !result.error) {
        // A FULL page load on purpose. The browser-side router remembers pages it
        // saw while logged out (for example "/ sends you to /login"); a normal
        // client navigation could reuse that and send you back here. A full load
        // forgets all of it. replace, not assign: Back skips the login form.
        window.location.replace("/");
        return;
      }
      setError(WRONG);
    } catch {
      setError("Could not reach the server. Try again.");
    }
    setPending(false);
  }

  return (
    <Card className="h-fit w-full max-w-sm">
      <CardHeader>
        <CardTitle className="text-2xl font-semibold">Log in</CardTitle>
        <CardDescription>Owner and staff use the same page.</CardDescription>
      </CardHeader>
      <form onSubmit={onSubmit}>
        <CardContent className="flex flex-col gap-4">
          {error && (
            <Alert variant="destructive" className="border-destructive/30 bg-destructive/5">
              <AlertDescription className="text-destructive">{error}</AlertDescription>
            </Alert>
          )}
          <div className="flex flex-col gap-2">
            <Label htmlFor="username">Username</Label>
            <Input id="username" name="username" autoComplete="username" required maxLength={100} className="h-11" />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="password">Password</Label>
            <Input id="password" name="password" type="password" autoComplete="current-password" required maxLength={200} className="h-11" />
          </div>
          <Button type="submit" disabled={pending} className="h-11 text-base">
            {pending ? "Logging in…" : "Log in"}
          </Button>
        </CardContent>
        <CardFooter className="mt-4 text-sm text-muted-foreground">
          <div className="flex flex-col gap-1">
            <span>Demo accounts</span>
            <span>
              Owner: <strong className="text-foreground">demo_owner</strong> / owner123
            </span>
            <span>
              Staff: <strong className="text-foreground">demo_staff</strong> / staff123
            </span>
          </div>
        </CardFooter>
      </form>
    </Card>
  );
}
