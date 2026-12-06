// The one way the browser calls our API. Every form uses it, so every form
// handles errors the same way: a message for the whole form, and one per field.

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; error: string; fields: Record<string, string>; details: unknown };

export async function sendJson<T = unknown>(method: "POST" | "PUT" | "PATCH" | "DELETE", url: string, body?: unknown): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    return { ok: false, status: 0, error: "Could not reach the server. Check the connection and try again.", fields: {}, details: null };
  }

  const text = await res.text(); // 204 (deleted) has no body
  let json: { error?: string; details?: unknown } | null = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (res.ok) return { ok: true, data: json as T };

  if (res.status === 401) {
    return { ok: false, status: 401, error: "Your login has ended. Reload the page to log in again.", fields: {}, details: null };
  }
  // Our API answers {error, details}. For a form, details is {field: message}.
  // Some routes send more (the sales upload sends its whole preview), so the raw
  // details are passed on too, for the screens that know their shape.
  const details = json?.details ?? null;
  const fields = details && typeof details === "object" ? (details as Record<string, string>) : {};
  return { ok: false, status: res.status, error: json?.error ?? "Something went wrong", fields, details };
}
