import { isPushEndpoint, parseSubscriber } from "@/lib/push/subscription";
import { PushService } from "@/services/push.service";

const MAX_BODY_LENGTH = 4096;

const fail = (status: number, error: string) => Response.json({ error }, { status });

/** The parsed body, or the response that rejects it. */
async function readBody(request: Request): Promise<{ body: unknown } | { rejected: Response }> {
  if (Number(request.headers.get("content-length")) > MAX_BODY_LENGTH) return { rejected: fail(413, "Body too large") };
  const text = await request.text();
  if (text.length > MAX_BODY_LENGTH) return { rejected: fail(413, "Body too large") };
  try {
    return { body: JSON.parse(text) };
  } catch {
    return { rejected: fail(400, "Invalid JSON") };
  }
}

/** Saves a browser's subscription, or changes the sectors of an existing one. */
export async function PUT(request: Request) {
  if (PushService.publicKey() === null) return fail(503, "Notifications are not configured");
  const read = await readBody(request);
  if ("rejected" in read) return read.rejected;
  const subscriber = parseSubscriber(read.body);
  if (!subscriber) return fail(400, "Invalid subscription");

  try {
    const outcome = await PushService.subscribe(subscriber, request.headers.get("x-real-ip") ?? "unknown");
    if (outcome === "limited") return fail(429, "Too many subscriptions from this address");
    if (outcome === "full") return fail(503, "No room for new subscriptions");
  } catch (error) {
    console.error("[push] Could not save a subscription:", error);
    return fail(503, "Could not save the subscription");
  }
  return new Response(null, { status: 204 });
}

/** The endpoint is a secret only that browser knows, so it is enough to unsubscribe. */
export async function DELETE(request: Request) {
  const read = await readBody(request);
  if ("rejected" in read) return read.rejected;
  const endpoint = (read.body as { endpoint?: unknown } | null)?.endpoint;
  if (!isPushEndpoint(endpoint)) return fail(400, "Invalid endpoint");

  try {
    await PushService.unsubscribe(endpoint);
  } catch (error) {
    console.error("[push] Could not delete a subscription:", error);
    return fail(503, "Could not delete the subscription");
  }
  return new Response(null, { status: 204 });
}
