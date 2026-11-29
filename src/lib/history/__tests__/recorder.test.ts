import { describe, expect, it, vi } from "vitest";
import { createRunRecorder, ScrapeHistoryStore, SectorRecord } from "@/lib/history/recorder";
import { EvaluatedArticle } from "@/lib/history/snapshot";

const NOW = new Date("2026-11-24T02:30:00Z"); // 23/11 en Buenos Aires

const ACTIVE: EvaluatedArticle = {
  url: "https://news.google.com/a",
  title: "Paro de trenes hoy",
  verdict: "active",
  reason: "paro hoy",
  domain: "infobae.com",
  publishedAt: "2026-11-24T01:00:00.000Z",
};

function fakeStore(overrides: Partial<ScrapeHistoryStore> = {}) {
  const store = {
    startRun: vi.fn(async () => "run-1"),
    recordSector: vi.fn<ScrapeHistoryStore["recordSector"]>(async () => {}),
    finishRun: vi.fn(async () => {}),
    ...overrides,
  };
  return store;
}

const silentLog = () => vi.fn();

describe("createRunRecorder", () => {
  it("guarda cada sector con su snapshot y la fecha operativa de Buenos Aires", async () => {
    const store = fakeStore();
    const recorder = await createRunRecorder(store, NOW, silentLog());

    await recorder.recordSector("tren", [ACTIVE]);
    await recorder.finish("ok");

    expect(store.startRun).toHaveBeenCalledOnce();
    expect(store.recordSector).toHaveBeenCalledWith("run-1", {
      sectorId: "tren",
      operationalDate: "2026-11-23",
      snapshot: { status: "active", confidence: 1 / 3, leadIndex: 0, sourceDomains: ["infobae.com"] },
      articles: [ACTIVE],
    });
    expect(store.finishRun).toHaveBeenCalledWith("run-1", "ok");
  });

  it("sin store no hace nada y no falla", async () => {
    const recorder = await createRunRecorder(null, NOW, silentLog());
    await expect(recorder.recordSector("tren", [ACTIVE])).resolves.toBeUndefined();
    await expect(recorder.finish("ok")).resolves.toBeUndefined();
  });

  it("si no puede abrir la corrida, desactiva el historial sin romper el scrape", async () => {
    const log = silentLog();
    const store = fakeStore({ startRun: vi.fn(async () => { throw new Error("db caída"); }) });
    const recorder = await createRunRecorder(store, NOW, log);

    await recorder.recordSector("tren", [ACTIVE]);
    await recorder.finish("ok");

    expect(store.recordSector).not.toHaveBeenCalled();
    expect(store.finishRun).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith("[history] No se pudo abrir la corrida:", "db caída");
  });

  it("un sector que falla al guardarse no corta los demás ni el cierre", async () => {
    const log = silentLog();
    const store = fakeStore({
      recordSector: vi.fn(async (_runId: string, record: SectorRecord) => {
        if (record.sectorId === "tren") throw new Error("timeout");
      }),
    });
    const recorder = await createRunRecorder(store, NOW, log);

    await expect(recorder.recordSector("tren", [ACTIVE])).resolves.toBeUndefined();
    await recorder.recordSector("subte", []);
    await recorder.finish("partial");

    expect(store.recordSector).toHaveBeenCalledTimes(2);
    expect(store.finishRun).toHaveBeenCalledWith("run-1", "partial");
    expect(log).toHaveBeenCalledWith("[history] No se pudo guardar el sector tren:", "timeout");
  });

  it("si falla el cierre lo registra y no lanza", async () => {
    const log = silentLog();
    const store = fakeStore({ finishRun: vi.fn(async () => { throw new Error("red"); }) });
    const recorder = await createRunRecorder(store, NOW, log);

    await expect(recorder.finish("failed")).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith("[history] No se pudo cerrar la corrida:", "red");
  });
});
