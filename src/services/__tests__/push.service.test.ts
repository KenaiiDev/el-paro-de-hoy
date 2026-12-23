import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PushService, type SectorNews } from "@/services/push.service";

const mocks = vi.hoisted(() => ({
  redis: { hgetall: vi.fn(), hset: vi.fn(), hdel: vi.fn(), hexists: vi.fn(), hlen: vi.fn(), set: vi.fn(), incr: vi.fn() },
  sendNotification: vi.fn(),
}));

vi.mock("@/lib/redis", () => ({ redis: mocks.redis }));
vi.mock("web-push", () => ({ sendNotification: mocks.sendNotification }));

const NOW = new Date("2026-12-23T12:00:00Z");
const strike = (id: "subte" | "banking" | "tren"): SectorNews => ({
  status: { id, isStrikeActive: true, affectedLines: [], headline: `Paro ${id}`, lastUpdate: NOW.toISOString() },
});
const subscriber = (name: string, sectors: string[]) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
  keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) },
  sectors,
});

function store(subscribers: Record<string, unknown>, log: Record<string, unknown> | null = null) {
  mocks.redis.hgetall.mockImplementation(async (key: string) => (key.includes("log") ? log : subscribers));
}
const sentTo = (name: string) =>
  mocks.sendNotification.mock.calls
    .filter(([s]) => s.endpoint.endsWith(`/${name}`))
    .map(([, payload]) => JSON.parse(payload));

describe("PushService", () => {
  beforeEach(() => {
    vi.stubEnv("VAPID_PUBLIC_KEY", "public");
    vi.stubEnv("VAPID_PRIVATE_KEY", "private");
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.redis.set.mockResolvedValue("OK");
    mocks.sendNotification.mockResolvedValue({});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.resetAllMocks();
  });

  it("sends each subscriber one message, only about their sectors", async () => {
    store({
      a: subscriber("both", ["subte", "banking"]),
      b: subscriber("one", ["banking"]),
      c: subscriber("none", ["health"]),
    });

    await PushService.notify([strike("subte"), strike("banking")], NOW);

    expect(sentTo("both")).toEqual([{ title: "Novedades sobre paros", body: "Paro hoy: Subtes y Bancarios" }]);
    expect(sentTo("one")).toEqual([{ title: "Paro bancario hoy", body: "Paro banking" }]);
    expect(sentTo("none")).toEqual([]);
  });

  it("remembers what it notified before sending it", async () => {
    store({ a: subscriber("a", ["subte"]) });
    mocks.sendNotification.mockImplementation(async () => {
      expect(mocks.redis.hset).toHaveBeenCalledWith(expect.stringContaining("log"), {
        subte: { activeOn: "2026-12-23", announced: [], noticedAt: NOW.toISOString() },
      });
    });

    await PushService.notify([strike("subte")], NOW);

    expect(mocks.sendNotification).toHaveBeenCalledTimes(1);
  });

  it("does not repeat a strike it already notified", async () => {
    store({ a: subscriber("a", ["subte"]) }, { subte: { activeOn: "2026-12-23", announced: [] } });

    await PushService.notify([strike("subte")], NOW);

    expect(mocks.sendNotification).not.toHaveBeenCalled();
  });

  it("deletes the subscriptions that no longer exist, and only those", async () => {
    store({ gone: subscriber("gone", ["subte"]), down: subscriber("down", ["subte"]), ok: subscriber("ok", ["subte"]) });
    mocks.sendNotification.mockImplementation(async (s: { endpoint: string }) => {
      if (s.endpoint.endsWith("/gone")) throw Object.assign(new Error("gone"), { statusCode: 410 });
      if (s.endpoint.endsWith("/down")) throw Object.assign(new Error("down"), { statusCode: 503 });
    });

    await PushService.notify([strike("subte")], NOW);

    expect(mocks.redis.hdel).toHaveBeenCalledTimes(1);
    expect(mocks.redis.hdel).toHaveBeenCalledWith(expect.any(String), "gone");
    expect(sentTo("ok")).toHaveLength(1);
  });

  it.each([
    ["at night", () => {}, new Date("2026-12-23T05:00:00Z")],
    ["without keys", () => vi.stubEnv("VAPID_PRIVATE_KEY", ""), NOW],
    ["while another run is sending", () => mocks.redis.set.mockResolvedValue(null), NOW],
  ])("sends and records nothing %s", async (_, arrange, now) => {
    store({ a: subscriber("a", ["subte"]) });
    arrange();

    await PushService.notify([strike("subte")], now);

    expect(mocks.sendNotification).not.toHaveBeenCalled();
    expect(mocks.redis.hset).not.toHaveBeenCalled();
  });

  it("never throws", async () => {
    mocks.redis.set.mockRejectedValue(new Error("redis down"));
    await expect(PushService.notify([strike("subte")], NOW)).resolves.toBeUndefined();
  });

  it("stops taking new subscribers at the limit but still updates existing ones", async () => {
    const sub = { ...subscriber("a", []), sectors: ["subte" as const] };
    mocks.redis.hlen.mockResolvedValue(5000);
    mocks.redis.hexists.mockResolvedValue(0);
    expect(await PushService.subscribe(sub, "ip")).toBe("full");
    expect(mocks.redis.hset).not.toHaveBeenCalled();

    mocks.redis.hexists.mockResolvedValue(1);
    expect(await PushService.subscribe(sub, "ip")).toBe("saved");
    expect(mocks.redis.hset).toHaveBeenCalledTimes(1);
  });

  it("limits how many new subscriptions an address can add, not its updates", async () => {
    const sub = { ...subscriber("a", []), sectors: ["subte" as const] };
    mocks.redis.hlen.mockResolvedValue(0);
    mocks.redis.hexists.mockResolvedValue(0);
    mocks.redis.incr.mockResolvedValueOnce(30).mockResolvedValue(31);
    expect(await PushService.subscribe(sub, "ip")).toBe("saved");
    expect(await PushService.subscribe(sub, "ip")).toBe("limited");
    mocks.redis.hexists.mockResolvedValue(1);
    expect(await PushService.subscribe(sub, "ip")).toBe("saved");
  });

  it("stops sending before the function runs out of time", async () => {
    store(Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`s${i}`, subscriber(`s${i}`, ["subte"])])));
    vi.useFakeTimers({ toFake: ["Date"] });
    mocks.sendNotification.mockImplementation(async () => vi.setSystemTime(Date.now() + 30_000));

    await PushService.notify([strike("subte")], NOW);
    vi.useRealTimers();

    expect(mocks.sendNotification.mock.calls.length).toBeLessThan(40);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("out of time"));
  });
});
