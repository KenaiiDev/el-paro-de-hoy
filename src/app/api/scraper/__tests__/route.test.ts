import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/scraper/route";
import { SECTORS } from "@/lib/sectors";
import { CGT_STRIKE_HEADLINES, CGT_STRIKE_NOW } from "@/lib/scraper/__tests__/general-strike.fixtures";

const mocks = vi.hoisted(() => ({
  updateStatus: vi.fn(),
  getStatus: vi.fn(),
  recordSector: vi.fn(),
  finishRun: vi.fn(),
  fetchLinks: vi.fn(),
  fetchArticle: vi.fn(),
  notify: vi.fn(),
  getGeneral: vi.fn(),
  updateGeneral: vi.fn(),
}));

vi.mock("@/services/push.service", () => ({ PushService: { notify: mocks.notify } }));

vi.mock("@/services/sector.service", () => ({
  SectorService: {
    updateStatus: mocks.updateStatus,
    getStatus: mocks.getStatus,
    invalidateCache: vi.fn(),
  },
}));

vi.mock("@/services/general-strike.service", () => ({
  GeneralStrikeService: { get: mocks.getGeneral, update: mocks.updateGeneral },
}));

vi.mock("@/services/history.service", () => ({
  historyStoreFromEnv: () => ({
    startRun: async () => "run-1",
    recordSector: mocks.recordSector,
    finishRun: mocks.finishRun,
  }),
}));

vi.mock("@/lib/scraper/google-news", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/scraper/google-news")>()),
  fetchGoogleNewsLinks: mocks.fetchLinks,
  fetchArticle: mocks.fetchArticle,
  buildGoogleNewsUrl: () => "https://news.google.com/rss",
}));

const NO_LINKS = { links: [], rawElementsFound: 0, headlinesRejected: [] };

const BANK_STRIKE = {
  url: "https://news.google.com/rss/articles/bank",
  title: "Paro nacional de bancos: empieza hoy la segunda jornada de protesta",
  snippet: "",
  domain: "example.com",
  publishedAt: "2026-12-03T11:00:00.000Z",
};

function serveBankStrike(articlePublishedAt: string | null) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-03T12:00:00Z"));
  mocks.fetchLinks.mockImplementation(async (query: string) =>
    query === "paro bancario hoy argentina"
      ? { links: [BANK_STRIKE], rawElementsFound: 1, headlinesRejected: [] }
      : NO_LINKS
  );
  mocks.fetchArticle.mockResolvedValue({ text: "", publishedAt: articlePublishedAt });
}

const recordedSector = (id: string) =>
  mocks.recordSector.mock.calls.map(([, record]) => record).find((r) => r.sectorId === id);

describe("GET /api/scraper", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", "");
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.fetchLinks.mockResolvedValue(NO_LINKS);
    mocks.getStatus.mockResolvedValue(null);
    mocks.getGeneral.mockResolvedValue(null);
    // By default every page confirms it was published today.
    mocks.fetchArticle.mockImplementation(async () => ({ text: "", publishedAt: new Date().toISOString() }));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("records a sector in history even when updating Redis fails", async () => {
    mocks.updateStatus.mockImplementation(async (id: string) => {
      if (id === "tren") throw new Error("redis down");
    });
    const response = await GET(new NextRequest("http://localhost/api/scraper"));

    const recorded = mocks.recordSector.mock.calls.map(([, record]) => record.sectorId);
    expect(recorded).toContain("tren");
    expect(recorded).toHaveLength(SECTORS.length + 1); // and the general strike
    expect(response.status).toBe(207);
    expect((await response.json()).errors).toEqual([{ id: "tren", error: "redis down" }]);
    expect(mocks.finishRun).toHaveBeenCalledWith("run-1", "partial");
  });

  it("does not report a strike from an article the page dates years ago", async () => {
    serveBankStrike("2022-04-27T03:00:00.000Z");

    await GET(new NextRequest("http://localhost/api/scraper"));

    expect(mocks.updateStatus).toHaveBeenCalledWith("banking", expect.objectContaining({ isStrikeActive: false }));
    expect(recordedSector("banking").articles[0]).toMatchObject({
      verdict: "past",
      reason: "nota reciclada, publicada el 2022-04-27",
    });
  });

  it("still reports the strike when the article is from today", async () => {
    serveBankStrike("2026-12-03T11:00:00.000Z");

    await GET(new NextRequest("http://localhost/api/scraper"));

    expect(mocks.updateStatus).toHaveBeenCalledWith("banking", expect.objectContaining({ isStrikeActive: true }));
    expect(recordedSector("banking").articles[0]).toMatchObject({ verdict: "active" });
  });

  it("reports a strike announced days ago for today, read from the announcement", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-03T12:00:00Z")); // Thursday
    const announcement = {
      ...BANK_STRIKE,
      title: "Paro nacional de bancos el jueves 3 de diciembre",
      publishedAt: "2026-12-01T15:00:00.000Z",
    };
    mocks.fetchLinks.mockImplementation(async (query: string) =>
      query === "paro bancario hoy argentina"
        ? { links: [announcement], rawElementsFound: 1, headlinesRejected: [] }
        : NO_LINKS
    );
    mocks.fetchArticle.mockResolvedValue({ text: "", publishedAt: "2026-12-01T14:00:00.000Z" });

    await GET(new NextRequest("http://localhost/api/scraper"));

    expect(mocks.updateStatus).toHaveBeenCalledWith("banking", expect.objectContaining({ isStrikeActive: true }));
    expect(recordedSector("banking").articles[0]).toMatchObject({ verdict: "active" });
  });

  it("stores the nearest strike announced for a later day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-03T12:00:00Z")); // Thursday
    const later = { ...BANK_STRIKE, url: "https://example.com/later", title: "Paro nacional de bancos el martes" };
    const sooner = { ...BANK_STRIKE, url: "https://example.com/sooner", title: "Paro nacional de bancos el viernes" };
    mocks.fetchLinks.mockImplementation(async (query: string) =>
      query === "paro bancario hoy argentina"
        ? { links: [later, sooner], rawElementsFound: 2, headlinesRejected: [] }
        : NO_LINKS
    );

    await GET(new NextRequest("http://localhost/api/scraper"));

    expect(mocks.updateStatus).toHaveBeenCalledWith(
      "banking",
      expect.objectContaining({
        isStrikeActive: false,
        announced: { date: "2026-12-04", headline: sooner.title, url: sooner.url },
      })
    );
  });

  it("stores no announcement when the headline does not say the day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-03T12:00:00Z"));
    const vague = { ...BANK_STRIKE, title: "La Bancaria anunció un paro nacional de bancos" };
    mocks.fetchLinks.mockImplementation(async (query: string) =>
      query === "paro bancario hoy argentina"
        ? { links: [vague], rawElementsFound: 1, headlinesRejected: [] }
        : NO_LINKS
    );

    await GET(new NextRequest("http://localhost/api/scraper"));

    const [, stored] = mocks.updateStatus.mock.calls.find(([id]) => id === "banking")!;
    expect(stored.announced).toBeUndefined();
  });

  it("does not report yesterday's 'hoy' as a strike today", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-03T12:00:00Z"));
    const yesterdays = { ...BANK_STRIKE, title: "Paro nacional de bancos hoy", publishedAt: "2026-12-02T15:00:00.000Z" };
    mocks.fetchLinks.mockImplementation(async (query: string) =>
      query === "paro bancario hoy argentina"
        ? { links: [yesterdays], rawElementsFound: 1, headlinesRejected: [] }
        : NO_LINKS
    );

    await GET(new NextRequest("http://localhost/api/scraper"));

    expect(mocks.updateStatus).toHaveBeenCalledWith("banking", expect.objectContaining({ isStrikeActive: false }));
    expect(recordedSector("banking").articles[0]).toMatchObject({ verdict: "past" });
  });

  it("reads today's articles before older ones when there are more than it evaluates", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-03T12:00:00Z"));
    const older = Array.from({ length: 8 }, (_, i) => ({
      ...BANK_STRIKE,
      url: `https://news.google.com/rss/articles/old-${i}`,
      title: `Bancos: cambios en la atención al público ${i}, sin paro`,
      publishedAt: "2026-12-01T15:00:00.000Z",
    }));
    mocks.fetchLinks.mockImplementation(async (query: string) =>
      query === "paro bancario hoy argentina"
        ? { links: [...older, BANK_STRIKE], rawElementsFound: 9, headlinesRejected: [] }
        : NO_LINKS
    );

    await GET(new NextRequest("http://localhost/api/scraper"));

    expect(mocks.updateStatus).toHaveBeenCalledWith("banking", expect.objectContaining({ isStrikeActive: true }));
  });

  describe("an article whose own date does not back it", () => {
    const UNREADABLE = { text: "", publishedAt: null };
    const RECYCLED = { text: "", publishedAt: "2022-12-20T03:00:00.000Z" };
    const serve = (...titles: string[]) => {
      serveBankStrike(null);
      mocks.fetchLinks.mockImplementation(async (query: string) =>
        query === "paro bancario hoy argentina"
          ? {
              links: titles.map((title, i) => ({ ...BANK_STRIKE, title, url: `https://example.com/${i}` })),
              rawElementsFound: titles.length,
              headlinesRejected: [],
            }
          : NO_LINKS
      );
    };
    const bankNews = () =>
      mocks.notify.mock.calls[0][0].find((n: { status: { id: string } }) => n.status.id === "banking");

    // Seen on 2026-12-23: a note from 2022, listed as new, from a site the server could not open.
    it.each([
      ["El Banco Provincia no atenderá hoy por un paro de sus trabajadores", UNREADABLE, "possible"],
      ["El Banco Provincia no atenderá hoy por un paro de sus trabajadores", RECYCLED, "past"],
      ["Paro nacional de bancos el viernes", UNREADABLE, "possible"],
      ["Paro nacional de bancos el viernes", RECYCLED, "past"],
    ])("neither shows nor notifies it: %s %o", async (title, page, verdict) => {
      serve(title);
      mocks.fetchArticle.mockResolvedValue(page);

      await GET(new NextRequest("http://localhost/api/scraper"));

      expect(bankNews().status.isStrikeActive).toBe(false);
      expect(bankNews().status.announced).toBeUndefined();
      expect(recordedSector("banking").articles[0]).toMatchObject({ verdict });
    });

    it.each([UNREADABLE, RECYCLED])("does not tell subscribers the strike was lifted: %o", async (page) => {
      serve("La Bancaria levantó el paro de hoy");
      mocks.fetchArticle.mockResolvedValue(page);

      await GET(new NextRequest("http://localhost/api/scraper"));

      expect(bankNews().lift).toBeUndefined();
    });

    it("does not let a recycled lifted article end today's strike", async () => {
      serve("La Bancaria levantó el paro de hoy");
      mocks.fetchArticle.mockResolvedValue(RECYCLED);
      mocks.getStatus.mockImplementation(async (id: string) =>
        id === "banking"
          ? { id, isStrikeActive: true, affectedLines: [], headline: "Paro", lastUpdate: "2026-12-03T10:00:00.000Z" }
          : null
      );

      await GET(new NextRequest("http://localhost/api/scraper"));

      expect(bankNews().status.isStrikeActive).toBe(true);
    });

    it("still reports the strike when another article can be verified", async () => {
      serve("Paro de bancos hoy", "Paro nacional de bancos hoy en todo el país");
      mocks.fetchArticle.mockImplementation(async (url: string) =>
        url.endsWith("/0") ? UNREADABLE : { text: "", publishedAt: BANK_STRIKE.publishedAt }
      );

      await GET(new NextRequest("http://localhost/api/scraper"));

      expect(bankNews().status).toMatchObject({
        isStrikeActive: true,
        headline: "Paro nacional de bancos hoy en todo el país",
      });
    });
  });

  it("reports the school levels an education strike affects, across articles", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-09T12:00:00Z"));
    const article = (id: string, title: string) => ({
      url: `https://news.google.com/rss/articles/${id}`,
      title,
      snippet: "",
      domain: "example.com",
      publishedAt: "2026-12-09T11:00:00.000Z",
    });
    mocks.fetchLinks.mockImplementation(async (query: string) =>
      query === "paro docente hoy amba"
        ? {
            links: [
              article("uni", "Paro universitario hoy: no hay clases en la UBA"),
              article("school", "Paro docente hoy en escuelas secundarias del conurbano"),
            ],
            rawElementsFound: 2,
            headlinesRejected: [],
          }
        : NO_LINKS
    );

    await GET(new NextRequest("http://localhost/api/scraper"));

    expect(mocks.updateStatus).toHaveBeenCalledWith(
      "education",
      expect.objectContaining({ isStrikeActive: true, affectedLines: ["Universitario", "Secundaria"] })
    );
  });

  describe("a strike detected earlier today", () => {
    const MORNING_BANK_STRIKE = {
      id: "banking",
      isStrikeActive: true,
      affectedLines: [],
      headline: BANK_STRIKE.title,
      lastUpdate: "2026-12-03T10:00:00.000Z",
    };

    const savedStatus = (id: string) =>
      mocks.updateStatus.mock.calls.find(([sectorId]) => sectorId === id)?.[1];

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-03T15:00:00Z"));
      mocks.getStatus.mockImplementation(async (id: string) =>
        id === "banking" ? MORNING_BANK_STRIKE : null
      );
    });

    it("stays active when this run finds no article about it", async () => {
      const response = await GET(new NextRequest("http://localhost/api/scraper"));

      expect(response.status).toBe(200);
      expect(savedStatus("banking")).toMatchObject({
        isStrikeActive: true,
        headline: BANK_STRIKE.title,
        lastUpdate: "2026-12-03T15:00:00.000Z",
      });
      expect(savedStatus("justice")).toMatchObject({ isStrikeActive: false });
    });

    it("ends when this run finds the strike was lifted", async () => {
      mocks.fetchLinks.mockImplementation(async (query: string) =>
        query === "paro bancario hoy argentina"
          ? {
              links: [{ ...BANK_STRIKE, title: "La Bancaria levantó el paro de hoy" }],
              rawElementsFound: 1,
              headlinesRejected: [],
            }
          : NO_LINKS
      );

      await GET(new NextRequest("http://localhost/api/scraper"));

      expect(savedStatus("banking")).toMatchObject({ isStrikeActive: false });
    });

    it("falls back to this run's result when the previous status cannot be read", async () => {
      mocks.getStatus.mockRejectedValue(new Error("redis down"));

      const response = await GET(new NextRequest("http://localhost/api/scraper"));

      expect(response.status).toBe(200);
      expect(savedStatus("banking")).toMatchObject({ isStrikeActive: false });
    });
  });

  describe("on the general strike of 21/12/2026", () => {
    const savedSector = (id: string) => mocks.updateStatus.mock.calls.find(([sectorId]) => sectorId === id)?.[1];
    const run = () => GET(new NextRequest("http://localhost/api/scraper"));
    const links = CGT_STRIKE_HEADLINES.map(({ title, domain, publishedAt }, i) => ({
      url: `https://news.google.com/rss/articles/${i}`, title, domain, publishedAt, snippet: "",
    })).filter((l) => new Date(l.publishedAt) <= CGT_STRIKE_NOW);
    // What the coverage said: buses and trains did not join, the subway did.
    const BODY =
      "La UTA y La Fraternidad confirmaron que los colectivos y trenes funcionarán con normalidad durante el paro, mientras que los subtes harán un paro escalonado.";

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(CGT_STRIKE_NOW);
      mocks.fetchLinks.mockResolvedValue({ links, rawElementsFound: links.length, headlinesRejected: [] });
      mocks.fetchArticle.mockResolvedValue({ text: BODY, publishedAt: "2026-12-21T11:00:00.000Z" });
    });

    it("reports the general strike and only the sectors with an article of their own", async () => {
      const response = await run();

      expect(response.status).toBe(200);
      expect(mocks.updateGeneral).toHaveBeenCalledWith(
        expect.objectContaining({ id: "general", isStrikeActive: true, lastActiveOn: "2026-12-21" })
      );
      expect(savedSector("subte")).toMatchObject({ isStrikeActive: true });
      expect(savedSector("colectivo")).toMatchObject({ isStrikeActive: false });
      expect(savedSector("tren")).toMatchObject({ isStrikeActive: false });
      expect(recordedSector("general").snapshot.status).toBe("active");
    });

    it("stores the hours of each strike, read from the general coverage too", async () => {
      const text =
        "La CGT realiza un paro de cuatro horas (de 10 a 14). La medida de fuerza de los bancarios se extenderá entre las 13 y las 17. " +
        "Las líneas D y H frenarán de 11 a 12; las líneas B y C, de 12 a 13; la línea E y el Premetro, de 13 a 14; y la línea A, de 14 a 15.";
      mocks.fetchArticle.mockResolvedValue({ text, publishedAt: "2026-12-21T11:00:00.000Z" });

      await run();

      expect(mocks.updateGeneral).toHaveBeenCalledWith(expect.objectContaining({ hours: { from: 600, to: 840, outlets: expect.any(Number) } }));
      expect(savedSector("subte").hours).toMatchObject({ from: 660, to: 900, staggered: true });
      expect(savedSector("subte").hours.lines).toHaveLength(7);
      expect(savedSector("banking").hours).toMatchObject({ from: 780, to: 1020 });
      expect(savedSector("colectivo").hours).toBeUndefined();
    });

    it("does not confirm buses or trains through an ambiguous headline", async () => {
      const ambiguous = { ...links[0], title: "Paro de transporte hoy: qué servicios funcionan" };
      mocks.fetchLinks.mockResolvedValue({ links: [ambiguous], rawElementsFound: 1, headlinesRejected: [] });

      await run();

      expect(savedSector("subte")).toMatchObject({ isStrikeActive: true });
      expect(savedSector("colectivo")).toMatchObject({ isStrikeActive: false });
      expect(savedSector("tren")).toMatchObject({ isStrikeActive: false });
    });

    it("keeps the sectors with their own strike when the general one is lifted", async () => {
      mocks.getGeneral.mockResolvedValue({ id: "general", isStrikeActive: true, lastUpdate: "2026-12-21T12:30:00Z", lastActiveOn: "2026-12-21" });
      const lift = { ...links[0], url: "https://news.google.com/lift", title: "La CGT levantó el paro general", publishedAt: "2026-12-21T12:50:00.000Z" };
      mocks.fetchLinks.mockResolvedValue({ links: [...links, lift], rawElementsFound: 1, headlinesRejected: [] });

      await run();

      expect(mocks.updateGeneral).toHaveBeenCalledWith(expect.objectContaining({ isStrikeActive: false }));
      expect(savedSector("subte")).toMatchObject({ isStrikeActive: true });
      const news = mocks.notify.mock.calls[0][0].find((n: { status: { id: string } }) => n.status.id === "general");
      expect(news.lift).toMatchObject({ headline: lift.title });
    });

    it("still updates the sectors when the general strike cannot be read", async () => {
      mocks.getGeneral.mockRejectedValue(new Error("redis down"));

      const response = await run();

      expect(response.status).toBe(207);
      expect((await response.json()).errors).toEqual([{ id: "general", error: "redis down" }]);
      expect(savedSector("subte")).toMatchObject({ isStrikeActive: true });
      expect(mocks.updateGeneral).not.toHaveBeenCalled();
    });
  });

  describe("push notices", () => {
    const newsOf = (id: string) => mocks.notify.mock.calls[0][0].find((n: { status: { id: string } }) => n.status.id === id);
    const serve = (title: string) => {
      serveBankStrike(BANK_STRIKE.publishedAt);
      mocks.fetchLinks.mockImplementation(async (query: string) =>
        query === "paro bancario hoy argentina"
          ? { links: [{ ...BANK_STRIKE, title }], rawElementsFound: 1, headlinesRejected: [] }
          : NO_LINKS
      );
    };

    it("hands over the statuses it stored, without the sectors that failed", async () => {
      serveBankStrike(BANK_STRIKE.publishedAt);
      mocks.updateStatus.mockImplementation(async (id: string) => {
        if (id === "tren") throw new Error("redis down");
      });

      await GET(new NextRequest("http://localhost/api/scraper"));

      expect(mocks.notify).toHaveBeenCalledTimes(1);
      expect(newsOf("banking")).toMatchObject({ status: { isStrikeActive: true } });
      expect(newsOf("banking").lift).toBeUndefined();
      expect(newsOf("tren")).toBeUndefined();
      mocks.updateStatus.mockReset();
    });

    const serveAll = (...articles: { title: string; publishedAt: string | null }[]) => {
      serveBankStrike(BANK_STRIKE.publishedAt);
      mocks.fetchLinks.mockImplementation(async (query: string) =>
        query === "paro bancario hoy argentina"
          ? {
              links: articles.map((a, i) => ({ ...BANK_STRIKE, ...a, url: `https://example.com/${i}` })),
              rawElementsFound: articles.length,
              headlinesRejected: [],
            }
          : NO_LINKS
      );
    };
    const LIFTED = { title: "La Bancaria levantó el paro", publishedAt: "2026-12-03T11:30:00.000Z" };

    it.each([
      { title: "Paro de bancos hoy", publishedAt: "2026-12-03T10:00:00.000Z" },
      { title: "Paro de bancos el viernes 4 de diciembre", publishedAt: "2026-12-02T10:00:00.000Z" },
    ])("believes the lifted article over an older one: $title", async (older) => {
      serveAll(older, LIFTED);

      await GET(new NextRequest("http://localhost/api/scraper"));

      expect(newsOf("banking")).toMatchObject({ status: { isStrikeActive: false }, lift: { headline: LIFTED.title } });
      expect(newsOf("banking").status.announced).toBeUndefined();
      expect(recordedSector("banking").articles.map((a: { verdict: string }) => a.verdict)).toEqual(["lifted", "past"]);
    });

    it("believes a strike article newer than the lifted one", async () => {
      serveAll({ title: "Paro de bancos hoy", publishedAt: "2026-12-03T11:50:00.000Z" }, LIFTED);

      await GET(new NextRequest("http://localhost/api/scraper"));

      expect(newsOf("banking")).toMatchObject({ status: { isStrikeActive: true } });
    });

    it("skips an undated lifted article in favor of a dated one", async () => {
      serveAll({ ...LIFTED, title: "La Bancaria suspendió el paro", publishedAt: null }, LIFTED);

      await GET(new NextRequest("http://localhost/api/scraper"));

      expect(newsOf("banking").lift).toEqual({ headline: LIFTED.title, publishedAt: LIFTED.publishedAt });
    });

    it("hands over the article that says the strike was lifted", async () => {
      serve("La Bancaria levantó el paro de hoy");

      await GET(new NextRequest("http://localhost/api/scraper"));

      expect(newsOf("banking").lift).toEqual({
        headline: "La Bancaria levantó el paro de hoy",
        publishedAt: BANK_STRIKE.publishedAt,
      });
    });
  });
});
