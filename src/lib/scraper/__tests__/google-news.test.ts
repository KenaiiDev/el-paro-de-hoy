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

  it("accepts articles from today and the two previous days, so announcements are read", () => {
    const { links } = parseGoogleNewsFeed(
      feed(
        item({ title: "Paro de subte el jueves - A", pubDate: "Sun, 22 Nov 2026 03:00:00 GMT" }),
        item({ title: "Paro de trenes el martes - B", pubDate: "Mon, 23 Nov 2026 12:00:00 GMT" }),
        item({ title: "Paro de colectivos hoy - C", pubDate: "Tue, 24 Nov 2026 12:00:00 GMT" }),
        item({ title: "Paro de subte el lunes - D", pubDate: "Sun, 22 Nov 2026 02:59:00 GMT" })
      ),
      NOW
    );
    expect(links.map((l) => l.title)).toEqual([
      "Paro de subte el jueves",
      "Paro de trenes el martes",
      "Paro de colectivos hoy",
    ]);
  });

  it("descarta notas de hace más de dos días y titulares sin paro", () => {
    const result = parseGoogleNewsFeed(
      feed(
        item({ title: "Paro de subte - A", pubDate: "Sat, 21 Nov 2026 12:00:00 GMT" }),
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

  it("measures from the day Google News listed the article when it is known", () => {
    const listedTwoDaysAgo = "2026-12-01T15:00:00Z";
    expect(isRecycledArticle("2026-12-01T11:00:00Z", now, listedTwoDaysAgo)).toBe(false);
    expect(isRecycledArticle("2026-11-30T15:00:00Z", now, listedTwoDaysAgo)).toBe(false);
    expect(isRecycledArticle("2026-11-29T15:00:00Z", now, listedTwoDaysAgo)).toBe(true);
  });

  it("keeps the article when its date is unknown", () => {
    expect(isRecycledArticle(null, now)).toBe(false);
  });
});
