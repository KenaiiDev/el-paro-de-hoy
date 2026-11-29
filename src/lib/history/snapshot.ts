import { Verdict } from "@/lib/scraper/classifier";

export type SectorState = "normal" | "possible" | "announced" | "active" | "lifted";

export interface EvaluatedArticle {
  url: string;
  title: string;
  verdict: Verdict;
  reason: string;
  /** Dominio del medio (de `<source url>` del RSS), o null si no se conoce. */
  domain: string | null;
  /** Fecha de publicación en ISO, o null si el RSS no la trae. */
  publishedAt: string | null;
}

export interface SectorSnapshot {
  status: SectorState;
  confidence: number;
  /** Índice de la nota que respalda el estado, o null si el sector está normal. */
  leadIndex: number | null;
  sourceDomains: string[];
}

/**
 * Orden de prioridad entre estados. `active` va primero para que el snapshot
 * coincida siempre con `isStrikeActive`, que es lo que muestra la home.
 */
const STATE_PRIORITY: Exclude<SectorState, "normal">[] = ["active", "lifted", "announced", "possible"];

/** Cantidad de fuentes distintas con la que la confianza llega a 1. */
const SOURCES_FOR_FULL_CONFIDENCE = 3;

function stateOf(verdict: Verdict): SectorState {
  return (STATE_PRIORITY as string[]).includes(verdict) ? (verdict as SectorState) : "normal";
}

/**
 * Resume las notas de una corrida en el estado del sector.
 *
 * La confianza es provisoria hasta la Fase 3 (ponderación de fuentes): sólo
 * cuenta cuántas fuentes distintas respaldan el estado.
 */
export function deriveSectorSnapshot(articles: EvaluatedArticle[]): SectorSnapshot {
  const status = STATE_PRIORITY.find((state) => articles.some((a) => stateOf(a.verdict) === state));

  if (!status) {
    return { status: "normal", confidence: 0, leadIndex: null, sourceDomains: [] };
  }

  const supporting = articles.filter((a) => stateOf(a.verdict) === status);
  const distinctSources = new Set(supporting.map((a) => a.domain ?? a.url));
  const sourceDomains = Array.from(
    new Set(supporting.map((a) => a.domain).filter((d): d is string => d !== null))
  );

  return {
    status,
    confidence: Math.min(1, distinctSources.size / SOURCES_FOR_FULL_CONFIDENCE),
    leadIndex: articles.findIndex((a) => stateOf(a.verdict) === status),
    sourceDomains,
  };
}

/** Host de una URL en minúsculas y sin `www.`, o null si no es válida. */
export function domainFromUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return (host.startsWith("www.") ? host.slice(4) : host) || null;
  } catch {
    return null;
  }
}
