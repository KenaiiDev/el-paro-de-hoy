import type { AnnouncedStrike } from "@/types/strike";
import type { LiftedArticle } from "@/lib/push/notices";
import type { EvaluatedArticle } from "@/lib/history/snapshot";
import { mapSettled } from "@/lib/concurrency";
import { SECTORS } from "@/lib/sectors";
import { addDays, toBuenosAiresDate, toBuenosAiresIsoDate, toIsoDate } from "@/lib/time";
import {
  Classification,
  LIFTED_PATTERNS,
  STILL_ON_PATTERNS,
  VAGUE_LIFT,
  isOutsideAmba,
  questionSpans,
} from "./classifier";
import { ArticleLink, FetchedArticle, isRecycledArticle } from "./google-news";
import { hasAnyTerm, normalize, splitSegments } from "./text";
import { resolveTiming } from "./timing";

export const GENERAL_STRIKE_QUERIES = ["paro general", "paro CGT"];

/** A wrong general strike misleads everyone, so one outlet is not enough. */
const MIN_OUTLETS = 2;
/** Pages opened per run: each one can take seconds and the scraper has 60. */
const MAX_PAGES = 8;
const PAGE_CONCURRENCY = 4;

const SECTOR_KEYWORDS = SECTORS.flatMap((s) => s.strongKeywords.map(normalize));

const GENERAL = /(?<![\p{L}])(?:paro|huelga) general(?![\p{L}])/u;
const OF_THE_CGT = /(?<![\p{L}])(?:paro|huelga|medida de fuerza)(?: (?:general|nacional))?(?: de \S+ horas)? de (?:la )?cgt(?![\p{L}])/u;
const CGT = /(?<![\p{L}])cgt(?![\p{L}])/u;
const STRIKE = /(?<![\p{L}])(?:paro|huelga)(?![\p{L}])/u;

/** "paro docente", "paro general de colectivos": the strike of one sector. */
const OF_ONE_SECTOR = new RegExp(
  `(?:paro|huelga)(?: general| nacional)?(?: de| en)?(?: el| la| los| las)? (?:${SECTOR_KEYWORDS.join("|")})(?:e?s)?(?![\\p{L}])`,
  "u"
);

/** "Los municipales anunciaron un paro general": one union can call its own strike general. */
const ONE_UNION = /(?<![\p{L}])(?:sindicatos?|gremios?|trabajadores|empleados)(?![\p{L}])/u;

/** Google News also lists the general strikes of other countries. */
const OTHER_COUNTRIES = [
  "uruguay", "montevideo", "pit-cnt", "paraguay", "bolivia", "cob", "chile", "peru", "lima", "brasil",
  "colombia", "ecuador", "venezuela", "panama", "mexico", "haiti", "espana", "cataluna", "barcelona",
  "francia", "paris", "italia", "portugal", "belgica", "grecia", "israel", "india",
];

/** The strike is being discussed or called, which does not mean that it is on. */
const ONLY_DISCUSSED =
  /(?<![\p{L}])(?:defin|evalu|analiz|debat|amenaz|convoc|anunci|reun|adviert|advirti|podria|llam|exig|pid)\p{L}*/u;

const IS_OVER = /(?<![\p{L}])(?:tras|luego del?|despues del?|termino|finalizo|concluyo|cerro)(?![\p{L}])/u;

function isGeneral(segment: string): boolean {
  if (OF_THE_CGT.test(segment)) return true;
  if (OF_ONE_SECTOR.test(segment)) return false;
  if (CGT.test(segment)) return STRIKE.test(segment);
  return GENERAL.test(segment) && !ONE_UNION.test(segment) && !hasAnyTerm(segment, SECTOR_KEYWORDS);
}

/**
 * Whether a headline talks about a general strike, and when it is. Only one part
 * of the headline has to name it: joining the parts would make a strike out of
 * "La CGT: hay paro de subte". It says nothing about which sectors stop.
 */
export function classifyGeneralStrike(
  headline: string,
  now: Date = new Date(),
  publishedAt: string | null = null
): Classification {
  const text = normalize(headline);
  const segments = splitSegments(text, () => false).filter(isGeneral);
  const own = segments.join(" | ");

  if (segments.length === 0) return { verdict: "irrelevant", reason: "no menciona un paro general" };
  if (isOutsideAmba(text) || hasAnyTerm(text, OTHER_COUNTRIES)) {
    return { verdict: "irrelevant", reason: "paro general de otro lugar" };
  }

  const isAsked = segments.every((s) => questionSpans(headline).some((q) => q.includes(s)));
  const saysLifted = LIFTED_PATTERNS.some((p) => p.test(own.replace(VAGUE_LIFT, "")));
  if (saysLifted && !isAsked && !STILL_ON_PATTERNS.some((p) => p.test(own))) {
    // One union leaving, or a town's own strike ending, does not end it.
    return CGT.test(own) && !hasAnyTerm(own, SECTOR_KEYWORDS)
      ? { verdict: "lifted", confirmsLift: true, reason: "paro general levantado" }
      : { verdict: "possible", reason: "no está claro que la CGT haya levantado el paro" };
  }

  if (IS_OVER.test(own)) return { verdict: "past", reason: "el paro general ya terminó" };

  const ownTiming = resolveTiming(own, now, publishedAt);
  const { timing, date } = ownTiming.timing !== "unknown" ? ownTiming : resolveTiming(text, now, publishedAt);

  if (timing === "past") return { verdict: "past", timing, reason: "paro general de otro día" };
  if (timing === "future" && !isAsked) {
    return {
      verdict: "announced",
      timing,
      ...(date !== null && { announcedFor: date }),
      reason: "paro general anunciado para otro día",
    };
  }
  if (timing === "today" && !isAsked && !ONLY_DISCUSSED.test(own)) {
    return { verdict: "active", timing, reason: "paro general hoy" };
  }
  return { verdict: "possible", timing, reason: "menciona un paro general sin confirmar que sea hoy" };
}

/** The text of an article already checked to be about today's strike. */
export interface ArticlePage {
  outlet: string;
  text: string;
  publishedAt: string | null;
}

export interface GeneralStrikeFindings {
  active?: { headline: string; url: string };
  announced?: AnnouncedStrike;
  lift?: LiftedArticle;
  /** Pages about today's strike: they often give the hours of the sectors too. */
  pages: ArticlePage[];
  /** The articles whose page was opened, for the history. */
  evaluated: EvaluatedArticle[];
}

interface SearchContext {
  load: (url: string) => Promise<FetchedArticle>;
  now: Date;
  /** Last day (`YYYY-MM-DD`) a general strike was active. */
  lastActiveOn?: string;
}

interface Candidate {
  link: ArticleLink;
  classification: Classification;
}

/** Enough outlets agree and one of them names the CGT: a town's strike is also called general. */
function isConfirmed(candidates: Candidate[]): boolean {
  const outlets = new Set(candidates.map(({ link }) => link.domain ?? link.url));
  return outlets.size >= MIN_OUTLETS && candidates.some(({ link }) => CGT.test(normalize(link.title)));
}

/** "El paro del lunes", said on Tuesday, is last Monday's and not next Monday's. */
function echoesLastStrike({ link, classification }: Candidate, lastActiveOn: string | undefined): boolean {
  if (!lastActiveOn || !classification.announcedFor) return false;
  const weekLater = toIsoDate(addDays(toBuenosAiresDate(new Date(`${lastActiveOn}T12:00:00Z`)), 7));
  const day = Number(weekLater.slice(-2));
  return classification.announcedFor === weekLater && !new RegExp(`(?<!\\d)${day}(?!\\d)`).test(link.title);
}

/** Looks for a general strike in `links`, which come newest first. */
export async function findGeneralStrike(
  links: ArticleLink[],
  { load, now, lastActiveOn }: SearchContext
): Promise<GeneralStrikeFindings> {
  const candidates = links
    .map((link): Candidate => ({ link, classification: classifyGeneralStrike(link.title, now, link.publishedAt) }))
    .filter((c) => ["active", "announced", "lifted"].includes(c.classification.verdict))
    .filter((c) => !echoesLastStrike(c, lastActiveOn))
    .slice(0, MAX_PAGES);

  const pages = await mapSettled(candidates, PAGE_CONCURRENCY, ({ link }) => load(link.url));
  const checked = candidates.map((candidate, i): Candidate => {
    const page = pages[i];
    const publishedAt = page.status === "fulfilled" ? page.value.publishedAt : null;
    if (publishedAt === null) {
      return { ...candidate, classification: { verdict: "possible", reason: "no se pudo verificar la fecha de la nota" } };
    }
    if (isRecycledArticle(publishedAt, now, candidate.link.publishedAt)) {
      const reason = `nota reciclada, publicada el ${toBuenosAiresIsoDate(new Date(publishedAt))}`;
      return { ...candidate, classification: { verdict: "past", reason } };
    }
    return candidate;
  });

  // Undated, it could be about any earlier strike.
  const lifted = checked.find((c) => c.classification.verdict === "lifted" && c.link.publishedAt !== null)?.link;
  const current = checked.map((c): Candidate => {
    const isOlder =
      lifted?.publishedAt && c.link.publishedAt && new Date(c.link.publishedAt) < new Date(lifted.publishedAt);
    if (!isOlder || c.classification.verdict === "lifted") return c;
    return { ...c, classification: { verdict: "past", reason: "nota anterior a la que levanta el paro" } };
  });

  const today = current.filter((c) => c.classification.verdict === "active");
  const isActive = isConfirmed(today);

  const upcoming = current.filter((c) => c.classification.verdict === "announced" && c.classification.announcedFor);
  const date = [...new Set(upcoming.map((c) => c.classification.announcedFor as string))]
    .sort()
    .find((day) => isConfirmed(upcoming.filter((c) => c.classification.announcedFor === day)));
  const announcement = upcoming.find((c) => c.classification.announcedFor === date)?.link;

  return {
    ...(isActive && { active: { headline: today[0].link.title, url: today[0].link.url } }),
    ...(date && announcement && { announced: { date, headline: announcement.title, url: announcement.url } }),
    ...(lifted?.publishedAt && { lift: { headline: lifted.title, publishedAt: lifted.publishedAt } }),
    pages: isActive
      ? current.flatMap(({ link, classification }, i) => {
          const page = pages[i];
          if (classification.verdict !== "active" || page.status !== "fulfilled") return [];
          return [{ outlet: link.domain ?? link.url, text: page.value.text, publishedAt: link.publishedAt }];
        })
      : [],
    evaluated: current.map(({ link, classification }): EvaluatedArticle => {
      const isUnconfirmed =
        (classification.verdict === "active" && !isActive) ||
        (classification.verdict === "announced" && (!date || classification.announcedFor !== date));
      return {
        url: link.url,
        title: link.title,
        domain: link.domain,
        publishedAt: link.publishedAt,
        verdict: isUnconfirmed ? "possible" : classification.verdict,
        reason: isUnconfirmed ? "falta otro medio que lo confirme, o que nombre a la CGT" : classification.reason,
      };
    }),
  };
}
