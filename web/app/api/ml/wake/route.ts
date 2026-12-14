import { wakeMl } from "@/lib/ml";

// Public on purpose: the login page calls it before anyone is logged in.
// It wakes the private ML service and answers 204 (no content) whatever happens,
// so it tells the caller nothing about the service.
// POST, not GET: crawlers and link previews follow GET links and should not wake it.
//
// It waits for the ML service's answer before replying, on purpose. Cloud Run
// gives an instance CPU only while a request is open (request-based billing), so
// work left running after the reply could stall before the call goes out.
export async function POST() {
  await wakeMl();
  return new Response(null, { status: 204 });
}
