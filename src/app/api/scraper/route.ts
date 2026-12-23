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
  deduplicateByUrl,
  newestFirst,
  ArticleLink,
  FetchedArticle,
} from "@/lib/scraper/google-news";
import { agreeOnHours, extractStrikeHours } from "@/lib/scraper/strike-hours";
import { type ArticlePage, GENERAL_STRIKE_QUERIES, findGeneralStrike } from "@/lib/scraper/general-strike";
import { GeneralStrikeService } from "@/services/general-strike.service";
import { AnnouncedStrike, GeneralStrike, SectorId, SectorStatus, StrikeHours } from "@/types/strike";
import { createRunRecorder, RunOutcome } from "@/lib/history/recorder";
import { EvaluatedArticle } from "@/lib/history/snapshot";
import { historyStoreFromEnv } from "@/services/history.service";
import { PushService, type StrikeNews } from "@/services/push.service";
import type { LiftedArticle } from "@/lib/push/notices";
import { toBuenosAiresIsoDate } from "@/lib/time";
import { keepTodaysStrike } from "@/lib/strike-day";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_ARTICLES_PER_SECTOR = 8;
const SECTOR_CONCURRENCY = 3;
/** Sectors without lines to gather stop here: enough articles to compare the strike hours. */
const MAX_ACTIVE_PER_GENERIC_SECTOR = 3;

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
  /** The articles that put the sector on strike. */
  pages: ArticlePage[];
  evaluated: EvaluatedArticle[];
}

/** The hours that most of `pages` give for a sector or for the general strike. */
function hoursFrom(pages: ArticlePage[], scope: SectorConfig | "general"): StrikeHours | undefined {
  return agreeOnHours(
    pages.flatMap(({ outlet, text, publishedAt }) => {
      const hours = extractStrikeHours(text, scope, new Date(), publishedAt);
      return hours ? [{ outlet, hours }] : [];
    })
  );
}

async function collectLinks(queries: string[]): Promise<{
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
  const { links, queriesDebug } = await collectLinks(sector.queries);
  const isTransport = sector.kind === "bus" || sector.kind === "train" || sector.kind === "subway";
  // Transport lists lines and education lists school levels, gathered from every active article.
  const listsAffected = sector.kind !== "generic";

  const articlesDebug: ArticleDebug[] = [];
  const evaluated: EvaluatedArticle[] = [];
  const affectedLines = new Set<string>();
  const pages: ArticlePage[] = [];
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
      pages.push({ outlet: article.domain ?? article.url, text: (await loadPage()).text, publishedAt: article.publishedAt });
      if (!listsAffected && pages.length >= MAX_ACTIVE_PER_GENERIC_SECTOR) break;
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
    pages,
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

interface GeneralStrikeResult {
  status: GeneralStrike;
  lift?: LiftedArticle;
  pages: ArticlePage[];
  evaluated: EvaluatedArticle[];
}

async function scrapeGeneralStrike(previous: GeneralStrike | null): Promise<GeneralStrikeResult> {
  const now = new Date();
  const { links } = await collectLinks(GENERAL_STRIKE_QUERIES);
  const { active, announced, lift, pages, evaluated } = await findGeneralStrike(newestFirst(links), {
    load: fetchArticle,
    now,
    lastActiveOn: previous?.lastActiveOn,
  });

  const hours = hoursFrom(pages, "general");
  const found: GeneralStrike = {
    id: "general",
    isStrikeActive: active !== undefined,
    ...(active && { headline: active.headline, sourceUrl: active.url }),
    ...(hours && { hours }),
    lastUpdate: now.toISOString(),
    ...(announced && { announced }),
  };
  const status = keepTodaysStrike(previous, found, { lifted: lift !== undefined, now });
  const lastActiveOn = status.isStrikeActive ? toBuenosAiresIsoDate(now) : previous?.lastActiveOn;
  return { status: { ...status, ...(lastActiveOn && { lastActiveOn }) }, ...(lift && { lift }), pages, evaluated };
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

  // Runs next to the sectors and fails on its own: neither stops the other.
  // A sector on strike waits for it, to read its hours from these pages too.
  const generalRun = (async (): Promise<GeneralStrikeResult> => {
    // Without the previous state a strike found earlier today would be lost, so a failed read ends this part.
    const result = await scrapeGeneralStrike(await GeneralStrikeService.get());
    try {
      await GeneralStrikeService.update(result.status);
    } finally {
      await history.recordSector("general", result.evaluated);
    }
    return result;
  })().then(
    (result) => ({ result }),
    (error: unknown) => ({ error: error instanceof Error ? error.message : String(error) })
  );

  const settled = await mapSettled(SECTORS, SECTOR_CONCURRENCY, async (sector) => {
    const result = await scrapeSector(sector);
    if (result.status.isStrikeActive) {
      const general = await generalRun;
      const shared = "result" in general ? general.result.pages : [];
      const hours = hoursFrom([...result.pages, ...shared], sector);
      if (hours) result.status.hours = hours;
    }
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

  const general = await generalRun;
  if ("error" in general) {
    console.error("[scraper] General strike failed:", general.error);
    errors.push({ id: "general", error: general.error });
  }

  if (results.length > 0 || "result" in general) SectorService.invalidateCache();

  const body = {
    sectors: results.map((r) => r.status),
    ...("result" in general && { general: general.result.status }),
    errors,
    ...(includeDebug && {
      debug: results.map((r) => ({
        id: r.status.id,
        queries: r.queriesDebug,
        articles: r.articlesDebug,
      })),
      ...("result" in general && { generalArticles: general.result.evaluated }),
    }),
  };

  const outcome: RunOutcome =
    errors.length === 0 ? "ok" : results.length > 0 ? "partial" : "failed";
  await history.finish(outcome);

  // Last, so that slow push services cannot delay what the page shows.
  const news: StrikeNews[] = results.map(({ status, lift }) => ({ status, lift }));
  if ("result" in general) news.push({ status: general.result.status, lift: general.result.lift });
  await PushService.notify(news);

  // 207: algunos sectores fallaron; 500: fallaron todos.
  const status = outcome === "ok" ? 200 : outcome === "partial" ? 207 : 500;
  return NextResponse.json(body, { status });
}
