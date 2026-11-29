import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/scraper/route";
import { SECTORS } from "@/lib/sectors";

const mocks = vi.hoisted(() => ({
  updateStatus: vi.fn(),
  recordSector: vi.fn(),
  finishRun: vi.fn(),
}));

vi.mock("@/services/sector.service", () => ({
  SectorService: { updateStatus: mocks.updateStatus, invalidateCache: vi.fn() },
}));

vi.mock("@/services/history.service", () => ({
  historyStoreFromEnv: () => ({
    startRun: async () => "run-1",
    recordSector: mocks.recordSector,
    finishRun: mocks.finishRun,
  }),
}));

vi.mock("@/lib/scraper/google-news", () => ({
  fetchGoogleNewsLinks: async () => ({ links: [], rawElementsFound: 0, headlinesRejected: [] }),
  fetchArticleText: async () => "",
  buildGoogleNewsUrl: () => "https://news.google.com/rss",
}));

describe("GET /api/scraper", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", "");
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.updateStatus.mockImplementation(async (id: string) => {
      if (id === "tren") throw new Error("redis down");
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("records a sector in history even when updating Redis fails", async () => {
    const response = await GET(new NextRequest("http://localhost/api/scraper"));

    const recorded = mocks.recordSector.mock.calls.map(([, record]) => record.sectorId);
    expect(recorded).toContain("tren");
    expect(recorded).toHaveLength(SECTORS.length);
    expect(response.status).toBe(207);
    expect((await response.json()).errors).toEqual([{ id: "tren", error: "redis down" }]);
    expect(mocks.finishRun).toHaveBeenCalledWith("run-1", "partial");
  });
});
