import { ECDH } from "node:crypto";
import type { SectorId } from "@/types/strike";
import { SECTORS } from "@/lib/sectors";

export interface Subscriber {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  sectors: SectorId[];
}

/** Chrome and most Android browsers, Firefox, Safari and Edge. */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^jmt17\.google\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /\.push\.apple\.com$/,
  /\.notify\.windows\.com$/,
];

const MAX_ENDPOINT_LENGTH = 1024;

/**
 * The server sends a request to every stored endpoint, and anyone can store
 * one, so only the browsers' own push services are accepted.
 */
export function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > MAX_ENDPOINT_LENGTH) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    PUSH_HOSTS.some((host) => host.test(url.hostname))
  );
}

/** Unpadded base64url sizes of the 65-byte public key and the 16-byte secret. */
const P256DH = /^[\w-]{87}=?$/;
const AUTH = /^[\w-]{22}(?:==)?$/;

/** Encrypting for a key that is not on the curve fails on every send. */
function isPublicKey(value: string): boolean {
  if (!P256DH.test(value)) return false;
  try {
    ECDH.convertKey(value, "prime256v1", "base64url");
    return true;
  } catch {
    return false;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** `{ subscription, sectors }` as the browser sends it, or null if anything is off. */
export function parseSubscriber(body: unknown): Subscriber | null {
  if (!isRecord(body) || !isRecord(body.subscription) || !isRecord(body.subscription.keys)) return null;
  const { endpoint, keys } = body.subscription;
  const { p256dh, auth } = keys as Record<string, unknown>;

  if (!isPushEndpoint(endpoint)) return null;
  if (typeof p256dh !== "string" || !isPublicKey(p256dh)) return null;
  if (typeof auth !== "string" || !AUTH.test(auth)) return null;

  if (!Array.isArray(body.sectors) || body.sectors.length === 0) return null;
  const requested = new Set<unknown>(body.sectors);
  const sectors = SECTORS.map((s) => s.id).filter((id) => requested.has(id));
  if (sectors.length !== requested.size) return null;

  return { endpoint, keys: { p256dh, auth }, sectors };
}
