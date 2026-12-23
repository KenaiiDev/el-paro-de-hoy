import { NextRequest, NextResponse } from "next/server";
import { mapSettled } from "@/lib/concurrency";
import { SECTORS, SectorConfig } from "@/lib/sectors";
import { SectorService } from "@/services/sector.service";
import { Verdict, bodyConfirmsSector, classifyHeadline } from "@/lib/scraper/classifier";
import { extractAffectedLines } from "@/lib/scraper/line-extractor";
import {
  fetchGoogleNewsLinks,
  fetchArticle,
  buildGoogleNewsUrl,
  isRecycledArticle,
  ArticleLink,
  FetchedArticle,
} from "@/lib/scraper/google-news";
import { AnnouncedStrike, SectorId, SectorStatus } from "@/types/strike";
import { createRunRecorder, RunOutcome } from "@/lib/history/recorder";
import { EvaluatedArticle } from "@/lib/history/snapshot";
import { historyStoreFromEnv } from "@/services/history.service";
import { PushService } from "@/services/push.service";
import type { LiftedArticle } from "@/lib/push/notices";
import { toBuenosAiresIsoDate } from "@/lib/time";
import { keepTodaysStrike } from "@/lib/strike-day";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_ARTICLES_PER_SECTOR = 8;
const SECTOR_CONCURRENCY = 3;

interface QueryDebug {
  query: string;
  searchUrl: string;
  rawElementsFound: number;
  headlinesRejected: string[];
  linksAccepted: number;
}

interface ArticleDebug {
  url: string;
  title: string;
  verdict: Verdict;
  reason: string;
  linesFound: number;
}

interface SectorScrapeResult {
  status: SectorStatus;
  /** The newest article saying this sector's strike was lifted, if any. */
  lift?: LiftedArticle;
  queriesDebug: QueryDebug[];
  articlesDebug: ArticleDebug[];
  evaluated: EvaluatedArticle[];
}

function deduplicateByUrl(links: ArticleLink[]): ArticleLink[] {
  return Array.from(new Map(links.map((l) => [l.url, l])).values());
}

/**
 * Newest first, so older announcements never crowd today's news out of the
 * articles a sector evaluates. Undated articles count as today's.
 */
function newestFirst(links: ArticleLink[]): ArticleLink[] {
  const time = (l: ArticleLink) => (l.publishedAt === null ? Infinity : new Date(l.publishedAt).getTime());
  return [...links].sort((a, b) => time(b) - time(a) || 0);
}

async function collectLinksForSector(queries: string[]): Promise<{
  links: ArticleLink[];
  queriesDebug: QueryDebug[];
}> {
  const allLinks: ArticleLink[] = [];
  const queriesDebug: QueryDebug[] = [];

  for (const query of queries) {
    const result = await fetchGoogleNewsLinks(query);
    queriesDebug.push({
      query,
      searchUrl: buildGoogleNewsUrl(query),
      rawElementsFound: result.rawElementsFound,
      headlinesRejected: result.headlinesRejected,
      linksAccepted: result.links.length,
    });
    allLinks.push(...result.links);
  }

  return { links: deduplicateByUrl(allLinks), queriesDebug };
}

async function fetchPage(article: ArticleLink): Promise<FetchedArticle> {
  const fetched = await fetchArticle(article.url);
  return {
    text: fetched.text.length > article.snippet.length ? fetched.text : article.snippet,
    publishedAt: fetched.publishedAt,
  };
}

async function scrapeSector(sector: SectorConfig): Promise<SectorScrapeResult> {
  const { links, queriesDebug } = await collectLinksForSector(sector.queries);
  const isTransport = sector.kind === "bus" || sector.kind === "train" || sector.kind === "subway";
  // Transport lists lines and education lists school levels, gathered from every active article.
  const listsAffected = sector.kind !== "generic";

  const articlesDebug: ArticleDebug[] = [];
  const evaluated: EvaluatedArticle[] = [];
  const affectedLines = new Set<string>();
  let headline: string | undefined;
  let sourceUrl: string | undefined;
  let announced: AnnouncedStrike | undefined;
  let lift: LiftedArticle | undefined;

  for (const article of newestFirst(links).slice(0, MAX_ARTICLES_PER_SECTOR)) {
    const classification = classifyHeadline(article.title, sector, new Date(), article.publishedAt);
    let { verdict, reason } = classification;
    let linesFound = 0;
    let isVerified = true;

    // Articles come newest first, so this one was written before the strike was lifted.
    const isOlderThanLift =
      lift?.publishedAt && article.publishedAt && new Date(article.publishedAt) < new Date(lift.publishedAt);
    if (isOlderThanLift && (verdict === "active" || verdict === "announced" || verdict === "possible")) {
      verdict = "past";
      reason = "nota anterior a la que levanta el paro";
    }

    let page: FetchedArticle | undefined;
    const loadPage = async () => (page ??= await fetchPage(article));

    const needsSectorConfirmation =
      isTransport &&
      verdict === "possible" &&
      classification.strength === "weak" &&
      classification.timing === "today";

    if (needsSectorConfirmation && bodyConfirmsSector((await loadPage()).text, sector)) {
      verdict = "active";
      reason = "paro de transporte hoy, confirmado en el cuerpo de la nota";
    }

    // Google News serves years-old articles as new, so nothing is shown or
    // notified on the word of an article whose own page does not back its date.
    if (verdict === "active" || verdict === "announced" || verdict === "lifted") {
      const { publishedAt } = await loadPage();
      if (publishedAt === null) {
        isVerified = false;
        if (verdict !== "lifted") {
          verdict = "possible";
          reason = "no se pudo verificar la fecha de la nota";
        }
      } else if (isRecycledArticle(publishedAt, new Date(), article.publishedAt)) {
        isVerified = false;
        verdict = "past";
        reason = `nota reciclada, publicada el ${toBuenosAiresIsoDate(new Date(publishedAt))}`;
      }
    }

    if (verdict === "active" && listsAffected) {
      const { text } = await loadPage();
      // A level often appears only in the headline ("Paro universitario hoy").
      const source = sector.kind === "education" ? `${article.title}. ${text}` : text;
      const lines = extractAffectedLines(source, sector.kind);
      lines.forEach((l) => affectedLines.add(l));
      linesFound = lines.length;
    }

    // Only a strong sector match names the day: a loose "transporte" would mislabel the card.
    const { announcedFor, strength } = classification;
    if (verdict === "announced" && strength === "strong" && announcedFor && (!announced || announcedFor < announced.date)) {
      announced = { date: announcedFor, headline: article.title, url: article.url };
    }

    // Undated, it could be about any earlier strike.
    if (classification.confirmsLift && isVerified && article.publishedAt) {
      lift ??= { headline: article.title, publishedAt: article.publishedAt };
    }

    articlesDebug.push({ url: article.url, title: article.title, verdict, reason, linesFound });
    evaluated.push({
      url: article.url,
      title: article.title,
      verdict,
      reason,
      domain: article.domain,
      publishedAt: article.publishedAt,
    });

    if (verdict === "active") {
      if (headline === undefined) {
        headline = article.title;
        sourceUrl = article.url;
      }
      // Para sectores genéricos alcanza con una nota; en el resto seguimos juntando afectados.
      if (!listsAffected) break;
    }
  }

  return {
    status: {
      id: sector.id,
      isStrikeActive: headline !== undefined,
      affectedLines: Array.from(affectedLines),
      headline,
      ...(sourceUrl && { sourceUrl }),
      lastUpdate: new Date().toISOString(),
      ...(announced && { announced }),
    },
    ...(lift && { lift }),
    queriesDebug,
    articlesDebug,
    evaluated,
  };
}

/** Without the previous status the run still reports what it found itself. */
async function readPreviousStatus(id: SectorId): Promise<SectorStatus | null> {
  try {
    return await SectorService.getStatus(id);
  } catch (error) {
    console.error(`[scraper] Could not read the previous status of ${id}:`, error);
    return null;
  }
}

type AuthResult = { ok: true } | { ok: false; status: number; error: string };

/**
 * Exige `Authorization: Bearer <CRON_SECRET>`. Es el mismo header que envía
 * Vercel Cron, así que sirve tanto para GitHub Actions como para Vercel.
 * En desarrollo, si no hay CRON_SECRET definido, se permite el acceso.
 */
function authorize(request: NextRequest): AuthResult {
  const secret = process.env.CRON_SECRET;

  if (!secret) {
    if (process.env.NODE_ENV !== "production") return { ok: true };
    return { ok: false, status: 500, error: "CRON_SECRET no configurado" };
  }

  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return { ok: false, status: 401, error: "No autorizado" };
  }

  return { ok: true };
}

export async function GET(request: NextRequest) {
  const auth = authorize(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const includeDebug = request.nextUrl.searchParams.get("debug") === "1";

  const history = await createRunRecorder(historyStoreFromEnv());

  const settled = await mapSettled(SECTORS, SECTOR_CONCURRENCY, async (sector) => {
    const result = await scrapeSector(sector);
    // History keeps what was detected even if the Redis update fails.
    try {
      const previous = await readPreviousStatus(sector.id);
      const lifted = result.evaluated.some((a) => a.verdict === "lifted");
      result.status = keepTodaysStrike(previous, result.status, { lifted, now: new Date() });
      await SectorService.updateStatus(sector.id, result.status);
    } finally {
      await history.recordSector(sector.id, result.evaluated);
    }
    return result;
  });

  const results: SectorScrapeResult[] = [];
  const errors: { id: string; error: string }[] = [];

  settled.forEach((outcome, i) => {
    if (outcome.status === "fulfilled") {
      results.push(outcome.value);
    } else {
      const message =
        outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason);
      console.error(`[scraper] Sector ${SECTORS[i].id} falló:`, message);
      errors.push({ id: SECTORS[i].id, error: message });
    }
  });

  if (results.length > 0) SectorService.invalidateCache();

  const body = {
    sectors: results.map((r) => r.status),
    errors,
    ...(includeDebug && {
      debug: results.map((r) => ({
        id: r.status.id,
        queries: r.queriesDebug,
        articles: r.articlesDebug,
      })),
    }),
  };

  const outcome: RunOutcome =
    errors.length === 0 ? "ok" : results.length > 0 ? "partial" : "failed";
  await history.finish(outcome);

  // Last, so that slow push services cannot delay what the page shows.
  await PushService.notify(results.map(({ status, lift }) => ({ status, lift })));

  // 207: algunos sectores fallaron; 500: fallaron todos.
  const status = outcome === "ok" ? 200 : outcome === "partial" ? 207 : 500;
  return NextResponse.json(body, { status });
}
