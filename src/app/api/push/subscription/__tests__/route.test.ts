import { createECDH } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, PUT } from "@/app/api/push/subscription/route";

const mocks = vi.hoisted(() => ({ subscribe: vi.fn(), unsubscribe: vi.fn(), publicKey: vi.fn() }));

vi.mock("@/services/push.service", () => ({ PushService: mocks }));

const endpoint = "https://fcm.googleapis.com/fcm/send/abc";
const VALID = {
  subscription: { endpoint, keys: { p256dh: createECDH("prime256v1").generateKeys("base64url"), auth: "a".repeat(22) } },
  sectors: ["subte"],
};
const request = (method: string, body: unknown) =>
  new Request("http://localhost/api/push/subscription", {
    method,
    headers: { "x-real-ip": "203.0.113.7" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("/api/push/subscription", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.publicKey.mockReturnValue("public");
    mocks.subscribe.mockResolvedValue("saved");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetAllMocks();
  });

  it("saves a subscription with its sectors", async () => {
    expect((await PUT(request("PUT", VALID))).status).toBe(204);
    expect(mocks.subscribe).toHaveBeenCalledWith({ ...VALID.subscription, sectors: ["subte"] }, "203.0.113.7");
  });

  it("answers 429 to an address that subscribes too many times", async () => {
    mocks.subscribe.mockResolvedValueOnce("limited");
    expect((await PUT(request("PUT", VALID))).status).toBe(429);
  });

  it.each([
    ["broken JSON", "{", 400],
    ["an invalid subscription", { ...VALID, sectors: [] }, 400],
    ["an oversized body", "x".repeat(5000), 413],
  ])("rejects %s", async (_, body, status) => {
    expect((await PUT(request("PUT", body))).status).toBe(status);
    expect(mocks.subscribe).not.toHaveBeenCalled();
  });

  it("answers 503 when it cannot take the subscription", async () => {
    mocks.subscribe.mockResolvedValueOnce("full");
    expect((await PUT(request("PUT", VALID))).status).toBe(503);
    mocks.subscribe.mockRejectedValueOnce(new Error("redis down"));
    expect((await PUT(request("PUT", VALID))).status).toBe(503);
    mocks.publicKey.mockReturnValue(null);
    expect((await PUT(request("PUT", VALID))).status).toBe(503);
  });

  it("deletes a subscription by its endpoint", async () => {
    expect((await DELETE(request("DELETE", { endpoint }))).status).toBe(204);
    expect(mocks.unsubscribe).toHaveBeenCalledWith(endpoint);
    expect((await DELETE(request("DELETE", { endpoint: "https://example.com" }))).status).toBe(400);
  });
});
