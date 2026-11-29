import { describe, expect, it } from "vitest";
import { parseGoogleNewsFeed } from "@/lib/scraper/google-news";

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
