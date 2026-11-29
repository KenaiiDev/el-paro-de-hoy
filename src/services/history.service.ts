import { RunOutcome, ScrapeHistoryStore, SectorRecord } from "@/lib/history/recorder";

const REQUEST_TIMEOUT_MS = 5000;

interface SupabaseConfig {
  url: string;
  key: string;
}

/**
 * Las claves nuevas (`sb_secret_…`) no son JWT y Supabase las rechaza como
 * Bearer: van sólo en `apikey`. La JWT `service_role` vieja va en los dos.
 */
function authHeaders(key: string): Record<string, string> {
  return key.startsWith("sb_")
    ? { apikey: key }
    : { apikey: key, Authorization: `Bearer ${key}` };
}

/** Historial de corridas en Supabase, vía PostgREST. */
export function createSupabaseHistoryStore(
  config: SupabaseConfig,
  fetchImpl: typeof fetch = fetch
): ScrapeHistoryStore {
  const baseUrl = config.url.replace(/\/+$/, "");

  async function request(path: string, init: RequestInit): Promise<Response> {
    // Un error de fetch puede citar el valor de un header: la clave nunca va al log.
    const response = await fetchImpl(`${baseUrl}/rest/v1/${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...authHeaders(config.key),
        ...init.headers,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }).catch((error: unknown) => {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(reason.replaceAll(config.key, "[redacted]"));
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`Supabase ${response.status} en ${path}: ${detail.slice(0, 200)}`);
    }
    return response;
  }

  return {
    async startRun() {
      const response = await request("scrape_runs?select=id", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({}),
      });
      const rows = (await response.json()) as { id?: unknown }[];
      const id = rows[0]?.id;
      if (typeof id !== "string") throw new Error("Supabase no devolvió el id de la corrida");
      return id;
    },

    async recordSector(runId: string, record: SectorRecord) {
      await request("rpc/record_sector_snapshot", {
        method: "POST",
        body: JSON.stringify({
          p_run_id: runId,
          p_sector_id: record.sectorId,
          p_operational_date: record.operationalDate,
          p_status: record.snapshot.status,
          p_confidence: record.snapshot.confidence,
          p_lead_position: record.snapshot.leadIndex,
          p_source_domains: record.snapshot.sourceDomains,
          p_articles: record.articles.map((a) => ({
            url: a.url,
            domain: a.domain,
            headline: a.title,
            published_at: a.publishedAt,
            verdict: a.verdict,
            reason: a.reason,
          })),
        }),
      });
    },

    async finishRun(runId: string, outcome: RunOutcome) {
      await request(`scrape_runs?id=eq.${encodeURIComponent(runId)}`, {
        method: "PATCH",
        body: JSON.stringify({ finished_at: new Date().toISOString(), outcome }),
      });
    },
  };
}

/** Store configurado por entorno, o null si falta `SUPABASE_URL` o `SUPABASE_SECRET_KEY`. */
export function historyStoreFromEnv(): ScrapeHistoryStore | null {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return null;
  return createSupabaseHistoryStore({ url, key });
}
