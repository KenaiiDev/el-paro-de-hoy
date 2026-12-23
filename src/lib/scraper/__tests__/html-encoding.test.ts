import { describe, expect, it } from "vitest";
import { decodeHtml } from "@/lib/scraper/html-encoding";
import { extractAffectedLines } from "@/lib/scraper/line-extractor";

const TEXT = "Paro de subte: la línea A, sin servicio según el cronograma";
const latin1 = (html: string) => Buffer.from(html, "latin1");
const utf8 = (html: string) => Buffer.from(html, "utf8");

describe("decodeHtml", () => {
  it("reads the charset from the Content-Type header", () => {
    expect(decodeHtml(latin1(TEXT), "text/html; charset=ISO-8859-1")).toBe(TEXT);
    expect(decodeHtml(utf8(TEXT), 'text/html; charset="utf-8"')).toBe(TEXT);
  });

  it.each(['<meta charset="iso-8859-1" />', '<meta http-equiv="Content-Type" content="text/html; charset=windows-1252">'])(
    "reads it from the page when the header does not say: %s",
    (meta) => expect(decodeHtml(latin1(meta + TEXT), "text/html")).toBe(meta + TEXT)
  );

  it("prefers the header over the page", () => {
    const html = `<meta charset="iso-8859-1">${TEXT}`;
    expect(decodeHtml(utf8(html), "text/html; charset=utf-8")).toBe(html);
  });

  it.each([undefined, "text/html", "text/html; charset=nonsense"])("falls back to UTF-8 with %s", (contentType) => {
    expect(decodeHtml(utf8(TEXT), contentType)).toBe(TEXT);
  });

  it("lets the affected lines be found in a Latin-1 article", () => {
    expect(extractAffectedLines(decodeHtml(latin1(TEXT), "text/html; charset=ISO-8859-1"), "subway")).toEqual(["Subte A"]);
    expect(extractAffectedLines(latin1(TEXT).toString("utf8"), "subway")).toEqual([]); // what happened before
  });
});
