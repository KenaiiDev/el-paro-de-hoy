import axios from "axios";
import * as cheerio from "cheerio";
import { GoogleDecoder } from "google-news-url-decoder";
import { isTodayInBuenosAires } from "@/lib/time";
import { domainFromUrl } from "@/lib/history/snapshot";
import { createThrottle, withRetry } from "@/lib/throttle";
import { STRIKE_TERMS } from "./classifier";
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

/** Sin fecha legible la nota se acepta, igual que antes. */
function isPublishedToday(publishedAt: string | null, now: Date): boolean {
  return publishedAt === null || isTodayInBuenosAires(publishedAt, now);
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

    if (!articleUrl || !isPublishedToday(publishedAt, now)) return;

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

/**
 * Devuelve el texto plano del artículo original, o "" si no se pudo obtener.
 * Nunca lanza: el llamador usa el snippet del RSS como respaldo.
 */
export async function fetchArticleText(googleNewsUrl: string): Promise<string> {
  const realUrl = await resolveRealUrl(googleNewsUrl);
  if (!realUrl) return "";

  try {
    const { data } = await axios.get(realUrl, {
      headers: REQUEST_HEADERS,
      timeout: ARTICLE_TIMEOUT_MS,
      maxRedirects: 5,
    });

    const $ = cheerio.load(data);
    $("script, style, nav, header, footer, aside").remove();
    return $("body").text().replace(/\s+/g, " ").trim();
  } catch (error) {
    console.warn(
      `[fetchArticleText] ${realUrl}:`,
      error instanceof Error ? error.message : error
    );
    return "";
  }
}
