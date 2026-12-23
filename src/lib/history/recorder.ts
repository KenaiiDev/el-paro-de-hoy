import { StrikeScope } from "@/types/strike";
import { toBuenosAiresIsoDate } from "@/lib/time";
import { deriveSectorSnapshot, EvaluatedArticle, SectorSnapshot } from "./snapshot";

export type RunOutcome = "ok" | "partial" | "failed";

export interface SectorRecord {
  sectorId: StrikeScope;
  /** Fecha de Buenos Aires (`YYYY-MM-DD`) en que arrancó la corrida. */
  operationalDate: string;
  snapshot: SectorSnapshot;
  articles: EvaluatedArticle[];
}

/** Puerto de persistencia del historial. La implementación real vive en `services/`. */
export interface ScrapeHistoryStore {
  startRun(): Promise<string>;
  recordSector(runId: string, record: SectorRecord): Promise<void>;
  finishRun(runId: string, outcome: RunOutcome): Promise<void>;
}

export interface RunRecorder {
  recordSector(sectorId: StrikeScope, articles: EvaluatedArticle[]): Promise<void>;
  finish(outcome: RunOutcome): Promise<void>;
}

type Log = (message: string, detail: string) => void;

/**
 * Total time a run may spend waiting on sector writes, so a slow store cannot
 * push the scraper past its `maxDuration`. Writes already in flight still finish.
 */
const SECTOR_WRITE_BUDGET_MS = 10_000;

/** Length limits enforced by the `articles` table. */
const MAX_URL_LENGTH = 2048;
const MAX_TEXT_LENGTH = 1000;

const truncate = (text: string) => Array.from(text).slice(0, MAX_TEXT_LENGTH).join("");

/** A truncated URL would point nowhere, so those articles are dropped instead. */
function fitToSchema(articles: EvaluatedArticle[]): EvaluatedArticle[] {
  return articles
    .filter((a) => a.url.length <= MAX_URL_LENGTH)
    .map((a) => ({ ...a, title: truncate(a.title), reason: truncate(a.reason) }));
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

const disabledRecorder: RunRecorder = {
  async recordSector() {},
  async finish() {},
};

/**
 * Abre una corrida en el historial. Nunca lanza: si la base no responde, el
 * scrape sigue y la home se sirve desde Redis igual que antes.
 */
export async function createRunRecorder(
  store: ScrapeHistoryStore | null,
  now: Date = new Date(),
  log: Log = console.error,
  clock: () => number = Date.now
): Promise<RunRecorder> {
  if (!store) return disabledRecorder;

  let runId: string;
  try {
    runId = await store.startRun();
  } catch (error) {
    log("[history] No se pudo abrir la corrida:", message(error));
    return disabledRecorder;
  }

  const operationalDate = toBuenosAiresIsoDate(now);

  let spentMs = 0;

  return {
    async recordSector(sectorId, articles) {
      if (spentMs >= SECTOR_WRITE_BUDGET_MS) {
        log("[history] Time budget exhausted, skipping sector:", sectorId);
        return;
      }

      const fitting = fitToSchema(articles);
      const dropped = articles.length - fitting.length;
      if (dropped > 0) log("[history] Dropped articles with an oversized URL:", `${sectorId}: ${dropped}`);

      const startedAt = clock();
      try {
        await store.recordSector(runId, {
          sectorId,
          operationalDate,
          snapshot: deriveSectorSnapshot(fitting),
          articles: fitting,
        });
      } catch (error) {
        log(`[history] No se pudo guardar el sector ${sectorId}:`, message(error));
      } finally {
        spentMs += clock() - startedAt;
      }
    },

    async finish(outcome) {
      try {
        await store.finishRun(runId, outcome);
      } catch (error) {
        log("[history] No se pudo cerrar la corrida:", message(error));
      }
    },
  };
}
