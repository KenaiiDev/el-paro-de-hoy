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

describe("history time budget", () => {
  function clockedStore(callMs: number) {
    let time = 0;
    const store = fakeStore({
      recordSector: vi.fn<ScrapeHistoryStore["recordSector"]>(async () => {
        time += callMs;
      }),
    });
    return { store, clock: () => time };
  }

  it("skips remaining sectors once the store has used up the budget", async () => {
    const log = silentLog();
    const { store, clock } = clockedStore(6_000);
    const recorder = await createRunRecorder(store, NOW, log, clock);

    await recorder.recordSector("tren", [ACTIVE]);
    await recorder.recordSector("subte", [ACTIVE]);
    await recorder.recordSector("health", [ACTIVE]);
    await recorder.finish("ok");

    expect(store.recordSector).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledWith("[history] Time budget exhausted, skipping sector:", "health");
    expect(store.finishRun).toHaveBeenCalledWith("run-1", "ok");
  });

  it("records every sector while the store is fast", async () => {
    const { store, clock } = clockedStore(100);
    const recorder = await createRunRecorder(store, NOW, silentLog(), clock);

    for (let i = 0; i < 10; i++) await recorder.recordSector("tren", [ACTIVE]);

    expect(store.recordSector).toHaveBeenCalledTimes(10);
  });
});

describe("oversized articles", () => {
  it("truncates long headlines and reasons instead of losing the sector", async () => {
    const store = fakeStore();
    const recorder = await createRunRecorder(store, NOW, silentLog());

    await recorder.recordSector("tren", [{ ...ACTIVE, title: "a".repeat(1500), reason: "b".repeat(1500) }]);

    const [article] = vi.mocked(store.recordSector).mock.calls[0][1].articles;
    expect(article.title).toHaveLength(1000);
    expect(article.reason).toHaveLength(1000);
  });

  it("drops articles with an oversized URL and derives the snapshot from the rest", async () => {
    const log = silentLog();
    const store = fakeStore();
    const recorder = await createRunRecorder(store, NOW, log);
    const oversized = { ...ACTIVE, url: `https://news.google.com/${"x".repeat(2048)}` };
    const announced: EvaluatedArticle = { ...ACTIVE, url: "https://news.google.com/b", verdict: "announced" };

    await recorder.recordSector("tren", [oversized, announced]);

    const record = vi.mocked(store.recordSector).mock.calls[0][1];
    expect(record.articles).toEqual([announced]);
    expect(record.snapshot).toMatchObject({ status: "announced", leadIndex: 0 });
    expect(log).toHaveBeenCalledWith("[history] Dropped articles with an oversized URL:", "tren: 1");
  });
});
