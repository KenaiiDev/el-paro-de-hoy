import { describe, expect, it } from "vitest";
import { extractPublishedAt, isRecycledArticle, parseGoogleNewsFeed } from "@/lib/scraper/google-news";

const NOW = new Date("2026-11-24T15:00:00Z");

function item(fields: { title: string; pubDate?: string; source?: string }): string {
  return `<item>
    <title>${fields.title}</title>
    <link>https://news.google.com/rss/articles/abc</link>
    ${fields.pubDate !== undefined ? `<pubDate>${fields.pubDate}</pubDate>` : ""}
    <description>&lt;a&gt;resumen&lt;/a&gt;</description>
    ${fields.source ?? ""}
  </item>`;
}

const feed = (...items: string[]) => `<rss><channel>${items.join("")}</channel></rss>`;

describe("parseGoogleNewsFeed", () => {
  it("toma el dominio del medio de <source url> y la fecha de publicación en ISO", () => {
    const { links } = parseGoogleNewsFeed(
      feed(
        item({
          title: "Paro de colectivos hoy - Infobae",
          pubDate: "Tue, 24 Nov 2026 12:30:00 GMT",
          source: '<source url="https://www.infobae.com">Infobae</source>',
        })
      ),
      NOW
    );

    expect(links).toEqual([
      {
        url: "https://news.google.com/rss/articles/abc",
        title: "Paro de colectivos hoy",
        snippet: "resumen",
        domain: "infobae.com",
        publishedAt: "2026-11-24T12:30:00.000Z",
      },
    ]);
  });

  it("deja dominio y fecha en null cuando el RSS no los trae", () => {
    const { links } = parseGoogleNewsFeed(feed(item({ title: "Paro de trenes - Medio" })), NOW);
    expect(links[0]).toMatchObject({ domain: null, publishedAt: null });
  });

  it("sigue descartando notas de otro día y titulares sin paro", () => {
    const result = parseGoogleNewsFeed(
      feed(
        item({ title: "Paro de subte - A", pubDate: "Sun, 22 Nov 2026 12:00:00 GMT" }),
        item({ title: "Nuevo horario del subte - B", pubDate: "Tue, 24 Nov 2026 12:00:00 GMT" })
      ),
      NOW
    );
    expect(result.links).toEqual([]);
    expect(result.rawElementsFound).toBe(2);
    expect(result.headlinesRejected).toEqual(["Nuevo horario del subte - B"]);
  });
});

describe("extractPublishedAt", () => {
  it("reads the article:published_time meta tag", () => {
    const html = '<head><meta property="article:published_time" content="2022-04-27T00:00:00-03:00" /></head>';
    expect(extractPublishedAt(html)).toBe("2022-04-27T03:00:00.000Z");
  });

  it("falls back to datePublished in JSON-LD, including @graph", () => {
    const html = `<script type="application/ld+json">${JSON.stringify({
      "@graph": [{ "@type": "WebPage" }, { "@type": "NewsArticle", datePublished: "2026-12-02T08:52:00-03:00" }],
    })}</script>`;
    expect(extractPublishedAt(html)).toBe("2026-12-02T11:52:00.000Z");
  });

  it("returns null when the page has no readable date", () => {
    expect(extractPublishedAt("<p>sin fecha</p>")).toBeNull();
    expect(extractPublishedAt('<meta property="article:published_time" content="ayer" />')).toBeNull();
    expect(extractPublishedAt('<script type="application/ld+json">{broken</script>')).toBeNull();
  });
});

describe("isRecycledArticle", () => {
  const now = new Date("2026-12-03T12:00:00Z");

  it("flags an article published before yesterday in Buenos Aires", () => {
    expect(isRecycledArticle("2022-04-27T03:00:00Z", now)).toBe(true);
    expect(isRecycledArticle("2026-12-02T02:59:00Z", now)).toBe(true); // Dec 1, 23:59 in Buenos Aires
  });

  it("keeps articles from today or yesterday, such as an ongoing multi-day strike", () => {
    expect(isRecycledArticle("2026-12-03T11:00:00Z", now)).toBe(false);
    expect(isRecycledArticle("2026-12-02T03:00:00Z", now)).toBe(false);
  });

  it("keeps the article when its date is unknown", () => {
    expect(isRecycledArticle(null, now)).toBe(false);
  });
});
