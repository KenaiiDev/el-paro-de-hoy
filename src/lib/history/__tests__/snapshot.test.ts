import { describe, expect, it } from "vitest";
import { deriveSectorSnapshot, domainFromUrl, EvaluatedArticle } from "@/lib/history/snapshot";
import { Verdict } from "@/lib/scraper/classifier";

function article(verdict: Verdict, domain: string | null = "infobae.com", url?: string): EvaluatedArticle {
  return {
    url: url ?? `https://news.google.com/${verdict}/${domain}/${Math.random()}`,
    title: `titular ${verdict}`,
    verdict,
    reason: "motivo",
    domain,
    publishedAt: null,
  };
}

describe("deriveSectorSnapshot", () => {
  it("sin notas el sector queda normal, sin confianza ni titular", () => {
    expect(deriveSectorSnapshot([])).toEqual({
      status: "normal",
      confidence: 0,
      leadIndex: null,
      sourceDomains: [],
    });
  });

  it("los veredictos que no indican paro dejan el sector normal", () => {
    const snapshot = deriveSectorSnapshot([
      article("past"),
      article("not-affected"),
      article("irrelevant"),
    ]);
    expect(snapshot.status).toBe("normal");
    expect(snapshot.leadIndex).toBeNull();
    expect(snapshot.confidence).toBe(0);
  });

  it("activo gana sobre levantado, anunciado y posible", () => {
    const snapshot = deriveSectorSnapshot([
      article("possible"),
      article("announced"),
      article("lifted"),
      article("active", "clarin.com"),
    ]);
    expect(snapshot.status).toBe("active");
    expect(snapshot.leadIndex).toBe(3);
    expect(snapshot.sourceDomains).toEqual(["clarin.com"]);
  });

  it("respeta la prioridad levantado > anunciado > posible", () => {
    expect(deriveSectorSnapshot([article("possible"), article("lifted")]).status).toBe("lifted");
    expect(deriveSectorSnapshot([article("possible"), article("announced")]).status).toBe("announced");
    expect(deriveSectorSnapshot([article("irrelevant"), article("possible")]).status).toBe("possible");
  });

  it("el titular principal es la primera nota con el veredicto ganador", () => {
    const snapshot = deriveSectorSnapshot([
      article("irrelevant"),
      article("active", "a.com"),
      article("active", "b.com"),
    ]);
    expect(snapshot.leadIndex).toBe(1);
  });

  it("la confianza crece con fuentes distintas y se topa en 1", () => {
    const one = deriveSectorSnapshot([article("active", "a.com"), article("active", "a.com")]);
    const two = deriveSectorSnapshot([article("active", "a.com"), article("active", "b.com")]);
    const many = deriveSectorSnapshot(
      ["a.com", "b.com", "c.com", "d.com"].map((d) => article("active", d))
    );
    expect(one.confidence).toBeCloseTo(1 / 3);
    expect(two.confidence).toBeCloseTo(2 / 3);
    expect(many.confidence).toBe(1);
    expect(two.sourceDomains).toEqual(["a.com", "b.com"]);
  });

  it("una nota sin dominio conocido cuenta como una fuente aparte", () => {
    const snapshot = deriveSectorSnapshot([
      article("active", null, "https://x/1"),
      article("active", null, "https://x/2"),
    ]);
    expect(snapshot.confidence).toBeCloseTo(2 / 3);
    expect(snapshot.sourceDomains).toEqual([]);
  });
});

describe("domainFromUrl", () => {
  it("devuelve el host en minúsculas y sin www", () => {
    expect(domainFromUrl("https://WWW.Infobae.com/sociedad/nota")).toBe("infobae.com");
    expect(domainFromUrl("https://tn.com.ar")).toBe("tn.com.ar");
  });

  it("devuelve null si la URL falta o no es válida", () => {
    expect(domainFromUrl(undefined)).toBeNull();
    expect(domainFromUrl("")).toBeNull();
    expect(domainFromUrl("no es una url")).toBeNull();
    expect(domainFromUrl("about:blank")).toBeNull();
  });
});
