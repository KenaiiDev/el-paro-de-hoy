import { describe, expect, it, vi } from "vitest";
import { createSupabaseHistoryStore } from "@/services/history.service";
import { SectorRecord } from "@/lib/history/recorder";

const URL_BASE = "https://proj.supabase.co";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function setup(key = "sb_secret_abc", response: Response = jsonResponse([{ id: "run-1" }])) {
  const fetchMock = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(async () => response.clone());
  const store = createSupabaseHistoryStore({ url: URL_BASE, key }, fetchMock as unknown as typeof fetch);
  return { store, fetchMock };
}

const headersOf = (init?: RequestInit) => new Headers(init?.headers);

const RECORD: SectorRecord = {
  sectorId: "tren",
  operationalDate: "2026-11-24",
  snapshot: { status: "active", confidence: 0.5, leadIndex: 0, sourceDomains: ["infobae.com"] },
  articles: [
    {
      url: "https://news.google.com/a",
      title: "Paro de trenes hoy",
      verdict: "active",
      reason: "paro hoy",
      domain: "infobae.com",
      publishedAt: "2026-11-24T12:00:00.000Z",
    },
  ],
};

describe("createSupabaseHistoryStore", () => {
  it("abre la corrida y devuelve su id", async () => {
    const { store, fetchMock } = setup();

    await expect(store.startRun()).resolves.toBe("run-1");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${URL_BASE}/rest/v1/scrape_runs?select=id`);
    expect(init?.method).toBe("POST");
    expect(headersOf(init).get("Prefer")).toBe("return=representation");
  });

  it("con una clave sb_secret la manda sólo en apikey", async () => {
    const { store, fetchMock } = setup("sb_secret_abc");
    await store.startRun();

    const headers = headersOf(fetchMock.mock.calls[0][1]);
    expect(headers.get("apikey")).toBe("sb_secret_abc");
    expect(headers.has("Authorization")).toBe(false);
  });

  it("con la JWT service_role vieja la manda también como Bearer", async () => {
    const { store, fetchMock } = setup("eyJhbGciOi.legacy.jwt");
    await store.startRun();

    const headers = headersOf(fetchMock.mock.calls[0][1]);
    expect(headers.get("apikey")).toBe("eyJhbGciOi.legacy.jwt");
    expect(headers.get("Authorization")).toBe("Bearer eyJhbGciOi.legacy.jwt");
  });

  it("guarda el sector con la función transaccional", async () => {
    const { store, fetchMock } = setup(undefined, new Response(null, { status: 204 }));

    await store.recordSector("run-1", RECORD);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${URL_BASE}/rest/v1/rpc/record_sector_snapshot`);
    expect(JSON.parse(String(init?.body))).toEqual({
      p_run_id: "run-1",
      p_sector_id: "tren",
      p_operational_date: "2026-11-24",
      p_status: "active",
      p_confidence: 0.5,
      p_lead_position: 0,
      p_source_domains: ["infobae.com"],
      p_articles: [
        {
          url: "https://news.google.com/a",
          domain: "infobae.com",
          headline: "Paro de trenes hoy",
          published_at: "2026-11-24T12:00:00.000Z",
          verdict: "active",
          reason: "paro hoy",
        },
      ],
    });
  });

  it("cierra la corrida con el resultado y la hora de fin", async () => {
    const { store, fetchMock } = setup(undefined, new Response(null, { status: 204 }));

    await store.finishRun("run-1", "partial");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${URL_BASE}/rest/v1/scrape_runs?id=eq.run-1`);
    expect(init?.method).toBe("PATCH");
    const body = JSON.parse(String(init?.body));
    expect(body.outcome).toBe("partial");
    expect(Number.isFinite(Date.parse(body.finished_at))).toBe(true);
  });

  it("una respuesta de error lanza con el status", async () => {
    const { store } = setup(undefined, jsonResponse({ message: "permission denied" }, 403));
    await expect(store.startRun()).rejects.toThrow("Supabase 403");
  });

  it("no incluye la clave en el mensaje cuando falla el request", async () => {
    const key = "sb_secret_abc\nxyz";
    const fetchImpl = (async () => {
      throw new TypeError(`Headers.append: "${key}" is an invalid header value.`);
    }) as unknown as typeof fetch;
    const store = createSupabaseHistoryStore({ url: URL_BASE, key }, fetchImpl);

    const error = await store.startRun().catch((e: Error) => e);

    expect((error as Error).message).toContain("[redacted]");
    expect((error as Error).message).not.toContain("sb_secret_abc");
  });
});
