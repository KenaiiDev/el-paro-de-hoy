import axios from "axios";
import * as cheerio from "cheerio";
import { GoogleDecoder } from "google-news-url-decoder";
import { toBuenosAiresIsoDate } from "@/lib/time";
import { domainFromUrl } from "@/lib/history/snapshot";
import { createThrottle, withRetry } from "@/lib/throttle";
import { STRIKE_TERMS } from "./classifier";
import { decodeHtml } from "./html-encoding";
import { hasAnyTerm, normalize } from "./text";

export interface ArticleLink {
  url: string;
  title: string;
  snippet: string;
  /** Dominio del medio según `<source url>`, o null si el RSS no lo trae. */
  domain: string | null;
  /** Fecha de publicación en ISO, o null si falta o no se puede leer. */
  publishedAt: string | null;
}

export interface FetchLinksResult {
  links: ArticleLink[];
  rawElementsFound: number;
  headlinesRejected: string[];
}

const RSS_TIMEOUT_MS = 8000;
const ARTICLE_TIMEOUT_MS = 8000;
const DECODE_TIMEOUT_MS = 8000;

/**
 * Google News limita las consultas en ráfaga (HTTP 429). Todas las consultas
 * al RSS pasan por una única cola con un intervalo mínimo entre ellas.
 */
const RSS_MIN_INTERVAL_MS = 750;
const RSS_RETRIES = 2;
const RSS_RETRY_BASE_DELAY_MS = 3000;
const throttleRss = createThrottle(RSS_MIN_INTERVAL_MS);

function isRateLimited(error: unknown): boolean {
  return axios.isAxiosError(error) && error.response?.status === 429;
}

const REQUEST_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  "Accept-Language": "es-AR,es;q=0.9",
};

/**
 * Filtro amplio para decidir qué titulares vale la pena clasificar.
 * La decisión fina la toma `classifyHeadline`.
 */
const HEADLINE_GATE_TERMS = [
  ...STRIKE_TERMS,
  "sin servicio",
  "protesta",
  "movilizacion",
  "no hay",
  "no funcionan",
  "paran",
  "adhieren",
];

function headlineMentionsStrike(title: string): boolean {
  return hasAnyTerm(normalize(title), HEADLINE_GATE_TERMS);
}

function extractTitleFromRssHeadline(headline: string): string {
  const lastDash = headline.lastIndexOf(" - ");
  return lastDash !== -1 ? headline.slice(0, lastDash) : headline;
}

function parseSnippetText(rawDescription: string): string {
  if (!rawDescription) return "";
  const $ = cheerio.load(rawDescription);
  return $("body").text().trim();
}

function parsePublishedAt(pubDateStr: string): string | null {
  if (!pubDateStr) return null;
  const pub = new Date(pubDateStr);
  return Number.isNaN(pub.getTime()) ? null : pub.toISOString();
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Articles from today and the two previous days (Buenos Aires) are read, so a
 * strike announced in advance is still found on its day. The classifier reads
 * "hoy" and "mañana" from each article's own date.
 */
const MAX_ARTICLE_AGE_DAYS = 2;

/** Sin fecha legible la nota se acepta, igual que antes. */
function isRecentArticle(publishedAt: string | null, now: Date): boolean {
  if (publishedAt === null) return true;
  const oldest = toBuenosAiresIsoDate(new Date(now.getTime() - MAX_ARTICLE_AGE_DAYS * DAY_MS));
  return toBuenosAiresIsoDate(new Date(publishedAt)) >= oldest;
}

export function buildGoogleNewsUrl(query: string): string {
  return `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=es-419&gl=AR&ceid=AR:es-419`;
}

export async function fetchGoogleNewsLinks(
  query: string
): Promise<FetchLinksResult> {
  const url = buildGoogleNewsUrl(query);
  const { data } = await withRetry(
    () => throttleRss(() => axios.get(url, { headers: REQUEST_HEADERS, timeout: RSS_TIMEOUT_MS })),
    { retries: RSS_RETRIES, baseDelayMs: RSS_RETRY_BASE_DELAY_MS, shouldRetry: isRateLimited }
  );

  return parseGoogleNewsFeed(data);
}

export function parseGoogleNewsFeed(data: string, now: Date = new Date()): FetchLinksResult {
  const $ = cheerio.load(data, { xmlMode: true });
  const items = $("item");
  const rawElementsFound = items.length;

  const links: ArticleLink[] = [];
  const headlinesRejected: string[] = [];

  items.each((_, el) => {
    const rawHeadline = $(el).find("title").first().text().trim();
    const title = extractTitleFromRssHeadline(rawHeadline);
    const publishedAt = parsePublishedAt($(el).find("pubDate").text().trim());
    const domain = domainFromUrl($(el).find("source").attr("url"));
    const rawDescription = $(el).find("description").text().trim();
    const snippet = parseSnippetText(rawDescription);

    const articleUrl =
      $(el).find("link").text().trim() ||
      $(el).find("guid").text().trim();

    if (!articleUrl || !isRecentArticle(publishedAt, now)) return;

    if (!headlineMentionsStrike(title)) {
      if (title.length > 0) headlinesRejected.push(rawHeadline);
      return;
    }

    links.push({ url: articleUrl, title, snippet, domain, publishedAt });
  });

  return { links, rawElementsFound, headlinesRejected };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout after ${ms}ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

async function resolveRealUrl(googleNewsUrl: string): Promise<string | null> {
  try {
    const decoder = new GoogleDecoder();
    const result = await withTimeout(decoder.decode(googleNewsUrl), DECODE_TIMEOUT_MS);
    return result.status && result.decoded_url ? result.decoded_url : null;
  } catch {
    return null;
  }
}

export function deduplicateByUrl(links: ArticleLink[]): ArticleLink[] {
  return Array.from(new Map(links.map((l) => [l.url, l])).values());
}

/**
 * Newest first, so older announcements never crowd today's news out of the
 * articles a sector evaluates. Undated articles count as today's.
 */
export function newestFirst(links: ArticleLink[]): ArticleLink[] {
  const time = (l: ArticleLink) => (l.publishedAt === null ? Infinity : new Date(l.publishedAt).getTime());
  return [...links].sort((a, b) => time(b) - time(a) || 0);
}

export interface FetchedArticle {
  /** Plain text of the original article, or "" when it could not be fetched. */
  text: string;
  /** Publication date declared by the article page, in ISO, or null. */
  publishedAt: string | null;
}

const PUBLISHED_META_SELECTORS = [
  'meta[property="article:published_time"]',
  'meta[itemprop="datePublished"]',
  'meta[name="pubdate"]',
];

function toIso(value: unknown): string | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function findDatePublished(node: unknown): string | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findDatePublished(child);
      if (found) return found;
    }
    return null;
  }
  if (node === null || typeof node !== "object") return null;
  const record = node as Record<string, unknown>;
  return toIso(record.datePublished) ?? findDatePublished(record["@graph"]);
}

/** Publication date the page declares in its metadata, or null if none is readable. */
export function extractPublishedAt(html: string): string | null {
  const $ = cheerio.load(html);
  for (const selector of PUBLISHED_META_SELECTORS) {
    const found = toIso($(selector).first().attr("content"));
    if (found) return found;
  }
  for (const script of $('script[type="application/ld+json"]').toArray()) {
    try {
      const found = findDatePublished(JSON.parse($(script).text()));
      if (found) return found;
    } catch {
      // Malformed JSON-LD is common; try the next block.
    }
  }
  return null;
}

/**
 * Google News sometimes serves years-old articles with a fresh pubDate. An
 * article the page itself dates more than a day before Google News listed it
 * (`listedAt`, the RSS pubDate; today when unknown) is recycled. One day is
 * allowed so an ongoing multi-day strike still counts.
 */
export function isRecycledArticle(
  publishedAt: string | null,
  now: Date = new Date(),
  listedAt: string | null = null
): boolean {
  if (publishedAt === null) return false;
  const published = new Date(publishedAt);
  if (Number.isNaN(published.getTime())) return false;
  const listed = listedAt !== null && !Number.isNaN(new Date(listedAt).getTime()) ? new Date(listedAt) : now;
  const dayBefore = toBuenosAiresIsoDate(new Date(listed.getTime() - DAY_MS));
  return toBuenosAiresIsoDate(published) < dayBefore;
}

/**
 * Fetches the original article. Never throws: an empty text and a null date
 * mean it could not be fetched, and the caller falls back to the RSS snippet.
 */
export async function fetchArticle(googleNewsUrl: string): Promise<FetchedArticle> {
  const empty: FetchedArticle = { text: "", publishedAt: null };
  const realUrl = await resolveRealUrl(googleNewsUrl);
  if (!realUrl) return empty;

  try {
    const { data, headers } = await axios.get<ArrayBuffer>(realUrl, {
      responseType: "arraybuffer",
      headers: REQUEST_HEADERS,
      timeout: ARTICLE_TIMEOUT_MS,
      maxRedirects: 5,
    });

    const contentType = headers["content-type"];
    const html = decodeHtml(new Uint8Array(data), typeof contentType === "string" ? contentType : undefined);
    const publishedAt = extractPublishedAt(html);
    const $ = cheerio.load(html);
    $("script, style, nav, header, footer, aside").remove();
    return { text: $("body").text().replace(/\s+/g, " ").trim(), publishedAt };
  } catch (error) {
    console.warn("[fetchArticle] %s:", realUrl, error instanceof Error ? error.message : error);
    return empty;
  }
}
