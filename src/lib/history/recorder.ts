import { SectorId } from "@/types/strike";
import { toBuenosAiresIsoDate } from "@/lib/time";
import { deriveSectorSnapshot, EvaluatedArticle, SectorSnapshot } from "./snapshot";

export type RunOutcome = "ok" | "partial" | "failed";

export interface SectorRecord {
  sectorId: SectorId;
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
  recordSector(sectorId: SectorId, articles: EvaluatedArticle[]): Promise<void>;
  finish(outcome: RunOutcome): Promise<void>;
}

type Log = (message: string, detail: string) => void;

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
  log: Log = console.error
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

  return {
    async recordSector(sectorId, articles) {
      try {
        await store.recordSector(runId, {
          sectorId,
          operationalDate,
          snapshot: deriveSectorSnapshot(articles),
          articles,
        });
      } catch (error) {
        log(`[history] No se pudo guardar el sector ${sectorId}:`, message(error));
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
