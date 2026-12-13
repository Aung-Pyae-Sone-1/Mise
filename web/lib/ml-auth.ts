// On Cloud Run the ML service is private: it only answers calls that carry a
// Google ID token proving the caller is the web app's service account (mise-web).
// Google's metadata server, reachable only from inside Cloud Run, hands that token
// to the running web app. No key file is stored anywhere.
//
// Locally and in Docker Compose there is no metadata server and the ML service is
// open, so no token is sent. Cloud Run sets K_SERVICE in every service it runs:
// that is how we know where we are.

const METADATA_URL =
  "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity";

// A token lasts one hour. Keep it, and fetch a new one when under 5 minutes are left,
// so a page does not wait for the metadata server on every forecast.
const REFRESH_BEFORE_MS = 5 * 60 * 1000;
let cached: { audience: string; token: string; expiresAt: number } | null = null;

// The extra headers for a call to the ML service: {} locally, the token on Cloud Run.
// Throws if the token cannot be had; the callers treat that like "service not reachable".
export async function mlAuthHeaders(serviceUrl: string): Promise<Record<string, string>> {
  if (!process.env.K_SERVICE) return {};

  // The token names the service it is for (the "audience"): the ML service's address.
  const audience = new URL(serviceUrl).origin;
  if (cached && cached.audience === audience && cached.expiresAt - Date.now() > REFRESH_BEFORE_MS) {
    return { authorization: `Bearer ${cached.token}` };
  }

  const res = await fetch(`${METADATA_URL}?audience=${encodeURIComponent(audience)}`, {
    headers: { "Metadata-Flavor": "Google" }, // the metadata server refuses requests without it
    signal: AbortSignal.timeout(2_000),
  });
  if (!res.ok) throw new Error(`metadata server answered ${res.status}`);
  const token = (await res.text()).trim();

  cached = { audience, token, expiresAt: expiryOf(token) };
  return { authorization: `Bearer ${token}` };
}

// The token is a JWT: three parts joined by dots, the middle one JSON (base64url)
// with "exp", the expiry in seconds. If it cannot be read, assume 55 minutes.
function expiryOf(token: string): number {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    if (typeof payload.exp === "number") return payload.exp * 1000;
  } catch {
    // fall through
  }
  return Date.now() + 55 * 60 * 1000;
}

// For the tests only: forget the kept token.
export function resetMlAuthCache() {
  cached = null;
}
