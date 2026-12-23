import { beforeEach, describe, expect, it, vi } from "vitest";
import { SECTORS } from "@/lib/sectors";
import { classifyHeadline } from "@/lib/scraper/classifier";
import { classifyGeneralStrike, findGeneralStrike } from "@/lib/scraper/general-strike";
import type { ArticleLink, FetchedArticle } from "@/lib/scraper/google-news";
import { CGT_STRIKE_HEADLINES, CGT_STRIKE_NOW } from "./general-strike.fixtures";

describe("classifyGeneralStrike on the headlines of 21/12/2026", () => {
  it.each(CGT_STRIKE_HEADLINES)("$general: $title", ({ title, publishedAt, general }) => {
    expect(classifyGeneralStrike(title, CGT_STRIKE_NOW, publishedAt).verdict).toBe(general);
  });

  it("never puts buses or trains on strike", () => {
    const transport = SECTORS.filter((s) => s.id === "colectivo" || s.id === "tren");
    for (const { title, publishedAt } of CGT_STRIKE_HEADLINES) {
      for (const sector of transport) {
        expect(classifyHeadline(title, sector, CGT_STRIKE_NOW, publishedAt).verdict, title).not.toBe("active");
      }
    }
  });
});

describe("classifyGeneralStrike", () => {
  const verdict = (title: string, publishedAt = "2026-12-21T11:00:00Z") =>
    classifyGeneralStrike(title, CGT_STRIKE_NOW, publishedAt).verdict;

  it("gives the day of a strike announced for later", () => {
    expect(
      classifyGeneralStrike("La CGT convocó a un paro general para el 29 de diciembre", CGT_STRIKE_NOW, "2026-12-21T11:00:00Z")
    ).toMatchObject({ verdict: "announced", announcedFor: "2026-12-29" });
  });

  it("does not join the parts of a headline", () => {
    expect(verdict("La CGT: hay paro de subte hoy")).toBe("irrelevant");
  });

  it.each([
    "La CGT define hoy si convoca a un paro general",
    "La CGT se reúne hoy y amenaza con un paro general",
    "¿Hay paro general hoy?",
  ])("does not take a strike that is only discussed for one that happens: %s", (title) => {
    expect(verdict(title)).not.toBe("active");
  });

  it.each([
    "Paro general de ATE hoy: qué servicios afecta",
    "Paro general de colectivos hoy",
    // Both seen on 23/12/2026: a town's workers, not a general strike.
    "Tensión en San Isidro: el Sindicato de Trabajadores Municipales anunció un paro general para el lunes 28 de diciembre",
    "San Isidro: los municipales anunciaron un paro general para el lunes 28 de diciembre",
    "La CGT apoya el paro docente de hoy",
    "Paro general en Uruguay hoy: qué servicios funcionan",
    "Huelga de la CGT en Francia hoy contra la reforma",
  ])("ignores the strike of one union or of another country: %s", (title) => {
    expect(verdict(title)).toBe("irrelevant");
  });

  it.each(["Terminó el paro de la CGT este lunes 21", "Tras el paro general, la CGT anunció hoy más medidas"])(
    "knows when it is over: %s",
    (title) => expect(verdict(title)).toBe("past")
  );

  it("recognizes that the CGT lifted it", () => {
    expect(classifyGeneralStrike("La CGT levantó el paro general de hoy", CGT_STRIKE_NOW, null)).toMatchObject({
      verdict: "lifted",
      confirmsLift: true,
    });
  });

  it.each([
    "La UTA levantó el paro general y habrá colectivos",
    "Levantaron el paro general en San Isidro",
    "En medio del paro de la CGT, dictan la conciliación obligatoria para aeronáuticos",
    "La CGT no levantó el paro general",
  ])("does not take another event for a lift: %s", (title) => {
    expect(verdict(title)).not.toBe("lifted");
  });
});

describe("findGeneralStrike", () => {
  const load = vi.fn<(url: string) => Promise<FetchedArticle>>();
  let links: ArticleLink[];
  const article = (title: string, domain: string, publishedAt: string | null = "2026-12-21T11:00:00.000Z") => ({
    url: `https://${domain}/${encodeURIComponent(title)}`, title, domain, publishedAt, snippet: "",
  });
  const TODAY = "Paro de la CGT este lunes 21: qué servicios funcionan";
  const find = (lastActiveOn?: string) => findGeneralStrike(links, { load, now: CGT_STRIKE_NOW, lastActiveOn });

  beforeEach(() => {
    load.mockReset();
    load.mockResolvedValue({ text: "", publishedAt: "2026-12-21T11:00:00.000Z" });
  });

  it("is active when two outlets say it is today", async () => {
    links = [article(TODAY, "a.com"), article(TODAY, "b.com")];
    expect(await find()).toMatchObject({ active: { headline: TODAY, url: links[0].url } });
  });

  it("is not active on the word of one outlet, however many articles it has", async () => {
    links = [article(TODAY, "a.com"), article(`${TODAY} hoy`, "a.com")];
    const found = await find();
    expect(found.active).toBeUndefined();
    expect(found.evaluated.map((a) => a.verdict)).toEqual(["possible", "possible"]);
  });

  it("needs one of the outlets to name the CGT", async () => {
    links = [article("Paro general hoy en San Isidro", "a.com"), article("San Isidro amaneció con un paro general hoy", "b.com")];
    const found = await find();
    expect(found.active).toBeUndefined();
    expect(found.evaluated.map((a) => a.verdict)).toEqual(["possible", "possible"]);

    links = [article("Paro general hoy: qué servicios funcionan", "a.com"), article(TODAY, "b.com")];
    expect((await find()).active).toBeDefined();
  });

  it("does not count articles whose page does not back their date", async () => {
    links = [article(TODAY, "a.com"), article(TODAY, "b.com"), article(TODAY, "c.com")];
    load.mockImplementation(async (url) => ({
      text: "",
      publishedAt: url.includes("a.com") ? "2026-12-21T11:00:00.000Z" : url.includes("b.com") ? null : "2019-05-29T11:00:00.000Z",
    }));
    const found = await find();
    expect(found.active).toBeUndefined();
    expect(found.evaluated.map((a) => a.verdict)).toEqual(["possible", "possible", "past"]);
  });

  it("is announced when two outlets name the same later day", async () => {
    links = [article("Paro general de la CGT el 29 de diciembre", "a.com"), article("La CGT hará un paro el martes 29 de diciembre", "b.com")];
    const found = await find();
    expect(found).toMatchObject({ announced: { date: "2026-12-29", url: links[0].url } });
    expect(found.active).toBeUndefined();
  });

  it("ignores the articles older than the one that lifts it", async () => {
    links = [
      article(TODAY, "a.com", "2026-12-21T10:00:00.000Z"),
      article(TODAY, "b.com", "2026-12-21T10:30:00.000Z"),
      article("La CGT levantó el paro general", "c.com", "2026-12-21T12:00:00.000Z"),
    ];
    const found = await find();
    expect(found.active).toBeUndefined();
    expect(found.lift).toEqual({ headline: "La CGT levantó el paro general", publishedAt: "2026-12-21T12:00:00.000Z" });
  });

  it("does not take last Monday's strike for one next Monday", async () => {
    links = [article("El paro de la CGT del lunes costó millones", "a.com", "2026-12-22T11:00:00.000Z"), article("Qué dejó el paro general del lunes", "b.com", "2026-12-22T11:00:00.000Z")];
    load.mockResolvedValue({ text: "", publishedAt: "2026-12-22T11:00:00.000Z" });
    const now = new Date("2026-12-22T13:00:00Z");
    expect((await findGeneralStrike(links, { load, now, lastActiveOn: "2026-12-21" })).announced).toBeUndefined();
    expect((await findGeneralStrike(links, { load, now })).announced?.date).toBe("2026-12-28");
  });
});
