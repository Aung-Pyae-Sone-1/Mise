import { z } from "zod";
import { HttpError } from "@/lib/auth/authorize";

// A NUMERIC(precision, scale) value, kept as exact text ("12.5"), never a float.
// Accepts 12.5 or "12.5" from JSON. A float like 0.30000000000000004 is refused.
export function decimal(precision: number, scale: number) {
  const pattern = new RegExp(`^\\d{1,${precision - scale}}(\\.\\d{1,${scale}})?$`);
  return z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .pipe(z.string().regex(pattern, `must be a number ≥ 0 with at most ${scale} decimals`));
}

export const positive = (precision: number, scale: number) =>
  decimal(precision, scale).refine((v) => Number(v) > 0, "must be more than 0");

export const name = z.string().trim().min(1, "is required").max(100, "is too long");

// "2026-11-28", and a real date (30 February is refused).
export const isoDate = z.iso.date();

// Reads the body as text, but stops as soon as it is larger than maxBytes.
// Without a limit, someone could send a huge body and fill the server's memory.
async function readText(req: Request, maxBytes: number): Promise<string> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new HttpError(413, `The request is larger than ${Math.round(maxBytes / 1024)} KB`);
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

// Reads the JSON body and checks it. Anything wrong becomes a 400 with a list of
// which field is wrong, so the screen can show it next to the right box.
export async function readBody<T extends z.ZodType>(
  req: Request,
  schema: T,
  maxBytes = 64 * 1024,
): Promise<z.output<T>> {
  const text = await readText(req, maxBytes);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new HttpError(400, "The body must be JSON");
  }
  const result = schema.safeParse(data);
  if (!result.success) {
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) {
      fields[issue.path.join(".") || "body"] ??= issue.message;
    }
    throw new HttpError(400, "Invalid input", fields);
  }
  return result.data;
}

// An id from the URL. Anything that is not a plain positive whole number is
// simply "not found": there is no such row.
export function parseId(raw: string): number {
  if (!/^[1-9]\d{0,14}$/.test(raw)) throw new HttpError(404, "Not found");
  return Number(raw);
}

export function notFound(): never {
  throw new HttpError(404, "Not found");
}
