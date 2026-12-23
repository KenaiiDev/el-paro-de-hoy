import { createECDH } from "node:crypto";
import { describe, expect, it } from "vitest";
import { isPushEndpoint, parseSubscriber } from "@/lib/push/subscription";

const P256DH = createECDH("prime256v1").generateKeys("base64url");
const VALID = {
  subscription: {
    endpoint: "https://fcm.googleapis.com/fcm/send/abc",
    expirationTime: null,
    keys: { p256dh: P256DH, auth: "a".repeat(22) },
  },
  sectors: ["subte", "banking"],
};
const withSubscription = (extra: object) => ({ ...VALID, subscription: { ...VALID.subscription, ...extra } });

describe("isPushEndpoint", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/abc",
    "https://wns2-bl2p.notify.windows.com/w/?token=abc",
  ])("accepts the push service %s", (endpoint) => {
    expect(isPushEndpoint(endpoint)).toBe(true);
  });

  it.each([
    "http://fcm.googleapis.com/abc",
    "https://169.254.169.254/latest/meta-data",
    "https://fcm.googleapis.com.evil.com/abc",
    "https://evilpush.apple.com/abc",
    "https://fcm.googleapis.com:8443/abc",
    "https://user:pass@fcm.googleapis.com/abc",
    `https://fcm.googleapis.com/${"a".repeat(2048)}`,
    "not a url",
    42,
  ])("rejects %s", (endpoint) => {
    expect(isPushEndpoint(endpoint)).toBe(false);
  });
});

describe("parseSubscriber", () => {
  it("keeps only the fields it needs", () => {
    expect(parseSubscriber({ ...VALID, sectors: ["subte", "banking", "subte"], extra: 1 })).toEqual({
      endpoint: VALID.subscription.endpoint,
      keys: VALID.subscription.keys,
      sectors: ["subte", "banking"],
    });
  });

  it.each([
    ["no body", null],
    ["no sectors", { ...VALID, sectors: [] }],
    ["an unknown sector", { ...VALID, sectors: ["subte", "taxis"] }],
    ["another host", withSubscription({ endpoint: "https://example.com/hook" })],
    ["no keys", withSubscription({ keys: undefined })],
    ["a key that is not on the curve", withSubscription({ keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } })],
    ["a short key", withSubscription({ keys: { p256dh: "abc", auth: "a".repeat(22) } })],
  ])("rejects %s", (_, body) => {
    expect(parseSubscriber(body)).toBeNull();
  });
});
