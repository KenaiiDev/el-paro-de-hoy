import { createHash } from "node:crypto";
import { sendNotification } from "web-push";
import type { SectorId, SectorStatus } from "@/types/strike";
import { mapSettled } from "@/lib/concurrency";
import { composeMessage, isQuietHour, planNotices, type LiftedArticle, type Notice, type NoticeLog } from "@/lib/push/notices";
import type { Subscriber } from "@/lib/push/subscription";
import { redis } from "@/lib/redis";

const SUBSCRIBERS_KEY = "push:v1:subscribers";
const LOG_KEY = "push:v1:log";
const LOCK_KEY = "push:v1:lock";

/** As long as a scraper run can last. */
const LOCK_SECONDS = 60;
/** What one run can notify comfortably before the function times out. */
const MAX_SUBSCRIBERS = 5000;
const SEND_CONCURRENCY = 25;
const SEND_TIMEOUT_MS = 5000;
/** A phone that was off for longer than this gets no stale notice. */
const MESSAGE_TTL_SECONDS = 12 * 60 * 60;

/** What a scraper run found out about a sector. */
export interface SectorNews {
  status: SectorStatus;
  lift?: LiftedArticle;
}

interface VapidDetails {
  subject: string;
  publicKey: string;
  privateKey: string;
}

/** The keys that identify this site to the push services, or null when they are not set. */
function vapidFromEnv(): VapidDetails | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return null;
  return { subject: process.env.VAPID_SUBJECT || "https://el-paro-de-hoy.vercel.app", publicKey, privateKey };
}

const fieldOf = (endpoint: string) => createHash("sha256").update(endpoint).digest("hex");

/** Records what is new since the last notices. It is saved before sending: a crash may lose a notice, never repeat it. */
async function takePendingNotices(news: SectorNews[], now: Date): Promise<Notice[]> {
  const logs = await redis.hgetall<Record<SectorId, NoticeLog>>(LOG_KEY);
  const updated: Record<string, NoticeLog> = {};
  const pending = news.flatMap(({ status, lift }) => {
    const { notices, log } = planNotices(status, { log: logs?.[status.id] ?? null, lift, now });
    if (notices.length > 0) updated[status.id] = log;
    return notices;
  });
  if (pending.length > 0) await redis.hset(LOG_KEY, updated);
  return pending;
}

async function deliver(notices: Notice[], vapidDetails: VapidDetails, now: Date): Promise<void> {
  const subscribers = Object.entries((await redis.hgetall<Record<string, Subscriber>>(SUBSCRIBERS_KEY)) ?? {});
  const gone: string[] = [];

  const settled = await mapSettled(subscribers, SEND_CONCURRENCY, async ([field, { endpoint, keys, sectors }]) => {
    const relevant = notices.filter((n) => sectors.includes(n.sector));
    if (relevant.length === 0) return;
    try {
      await sendNotification({ endpoint, keys }, JSON.stringify(composeMessage(relevant, now)), {
        vapidDetails,
        TTL: MESSAGE_TTL_SECONDS,
        urgency: "high",
        timeout: SEND_TIMEOUT_MS,
      });
    } catch (error) {
      const { statusCode } = error as { statusCode?: number };
      if (statusCode !== 404 && statusCode !== 410) throw error;
      gone.push(field);
    }
  });

  if (gone.length > 0) await redis.hdel(SUBSCRIBERS_KEY, ...gone);

  // Endpoints are private to each subscriber, so only the reason is logged.
  const failures = settled.flatMap((s) => (s.status === "rejected" ? [s.reason] : []));
  if (failures.length > 0) {
    const { statusCode, message } = failures[0] as { statusCode?: number; message?: string };
    console.error(`[push] ${failures.length} notifications failed. First one: ${statusCode ?? message}`);
  }
}

export const PushService = {
  /** Key the browser needs to subscribe, or null when notifications are off. */
  publicKey(): string | null {
    return vapidFromEnv()?.publicKey ?? null;
  },

  /** Saves or updates a subscriber. False when there is no room for a new one. */
  async subscribe(subscriber: Subscriber): Promise<boolean> {
    const field = fieldOf(subscriber.endpoint);
    if (!(await redis.hexists(SUBSCRIBERS_KEY, field)) && (await redis.hlen(SUBSCRIBERS_KEY)) >= MAX_SUBSCRIBERS) {
      console.error("[push] The subscriber limit was reached");
      return false;
    }
    await redis.hset(SUBSCRIBERS_KEY, { [field]: subscriber });
    return true;
  },

  async unsubscribe(endpoint: string): Promise<void> {
    await redis.hdel(SUBSCRIBERS_KEY, fieldOf(endpoint));
  },

  /** Tells subscribers what changed. Never throws: notices must not break a scraper run. */
  async notify(news: SectorNews[], now: Date = new Date()): Promise<void> {
    const vapidDetails = vapidFromEnv();
    if (!vapidDetails || isQuietHour(now)) return;
    try {
      // Two overlapping runs would send everything twice.
      if ((await redis.set(LOCK_KEY, 1, { nx: true, ex: LOCK_SECONDS })) === null) return;
      const notices = await takePendingNotices(news, now);
      if (notices.length > 0) await deliver(notices, vapidDetails, now);
    } catch (error) {
      console.error("[push] Could not send notices:", error);
    }
  },
};
