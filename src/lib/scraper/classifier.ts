import type { SectorConfig } from "@/lib/sectors";
import { countWords, findTerms, hasAnyTerm, hasTerm, normalize, splitSegments } from "./text";
import { Timing, resolveTiming } from "./timing";

/**
 * Veredicto de un titular para un sector.
 * - active:       hay paro hoy en el sector
 * - possible:     menciona un paro del sector pero falta confirmar que sea hoy
 *                 o que realmente afecte al sector (p.ej. sólo dice "transporte")
 * - announced:    paro anunciado para otro día
 * - past:         paro que ya ocurrió
 * - lifted:       paro levantado, suspendido o postergado
 * - not-affected: el sector funciona con normalidad / no adhiere
 * - irrelevant:   el titular no habla de un paro de este sector
 */
export type Verdict =
  | "active"
  | "possible"
  | "announced"
  | "past"
  | "lifted"
  | "not-affected"
  | "irrelevant";

export type MatchStrength = "strong" | "weak";

export interface Classification {
  verdict: Verdict;
  strength?: MatchStrength;
  timing?: Timing;
  /** For an announced strike, the day it happens (`YYYY-MM-DD`) when the headline names it. */
  announcedFor?: string;
  /** The sector's own sentence says its strike was lifted: sure enough to tell subscribers. */
  confirmsLift?: true;
  /** Explicación legible del veredicto, útil para depurar. */
  reason: string;
}

/** Términos que por sí solos indican una medida de fuerza. */
export const STRIKE_TERMS = [
  "paro",
  "huelga",
  "medida de fuerza",
  "medidas de fuerza",
  "retencion de tareas",
  "trabajo a reglamento",
  "quite de colaboracion",
  "asambleas",
  "jornada de protesta",
];

/** Frases de interrupción del servicio; pueden deberse a otras causas. */
const OUTAGE_PATTERNS = [
  /(?<![\p{L}])sin servicio(?![\p{L}])/u,
  /(?<![\p{L}])no hay(?![\p{L}])/u,
  /(?<![\p{L}])no funciona(?:n)?(?![\p{L}])/u,
  /(?<![\p{L}])paran(?![\p{L}])/u,
  /(?<![\p{L}])sin (?:colectivos|trenes|subtes?|clases|vuelos|bancos|recoleccion)(?![\p{L}])/u,
];

/** Causas de interrupción que no son un paro (son cortes, futura categoría). */
const NON_STRIKE_CAUSES = [
  "obras",
  "mantenimiento",
  "renovacion",
  "temporal",
  "tormenta",
  "lluvia",
  "inundacion",
  "accidente",
  "descarrilamiento",
  "robo de cables",
  "falla tecnica",
  "corte de luz",
  "apagon",
  "incendio",
  "feriado",
];

export const LIFTED_PATTERNS = [
  /levant(?:a|an|o|aron|ado|ada)\s+(?:el |la |los )?(?:paro|medida|huelga)/u,
  /(?:paro|medida|huelga)s?\s+(?:fue |queda |quedo )?(?:levantad|suspendid|postergad|desactivad)/u,
  /suspend(?:e|en|io|ieron)\s+(?:el |la )?(?:paro|medida|huelga)/u,
  /posterg(?:a|an|o|aron)\s+(?:el |la )?(?:paro|medida|huelga)/u,
  /desactiv(?:a|an|o|aron)\s+(?:el |la )?(?:paro|medida|huelga)/u,
  /descart(?:a|an|o|aron)\s+(?:el |la |un )?(?:paro|medida|huelga)/u,
  /se (?:cayo|levanto|suspendio) el paro/u,
  /dej(?:a|an|o|aron) sin efecto/u,
  /(?<!pese a (?:la )?)(?<!a pesar de (?:la )?)conciliacion obligatoria/u,
  /no (?:habra|hay|hubo) paro/u,
  /sin paro/u,
];

/** A conciliation can be requested, rejected or ignored, and "sin paro" says little: neither proves a lift. */
export const VAGUE_LIFT = /conciliacion obligatoria|sin paro/gu;

/** The strike goes on, whatever else the headline says was lifted or ordered. */
export const STILL_ON_PATTERNS = [
  /(?<![\p{L}])(?:sigue|siguen|continua|continuan|se mantiene|mantienen)(?![\p{L}])/u,
  /ratific\p{L}+ (?:el |la )?(?:paro|medida|huelga)/u,
  /rechaz\p{L}+ (?:la )?conciliacion/u,
  /(?<![\p{L}])no (?:se )?(?:levant|suspend|posterg|desactiv|descart)/u,
];

const NOT_AFFECTED_PATTERNS = [
  /con normalidad/u,
  /normalmente/u,
  /funciona(?:n)? normal/u,
  /servicio normal/u,
  /no adhiere(?:n)?/u,
  /no para(?:n)?(?![\p{L}])/u,
];

/** Lugares fuera del AMBA que suelen aparecer en notas de paros locales. */
const OTHER_JURISDICTIONS = [
  "cordoba",
  "rosario",
  "santa fe",
  "mendoza",
  "tucuman",
  "salta",
  "jujuy",
  "neuquen",
  "rio negro",
  "chubut",
  "santa cruz",
  "tierra del fuego",
  "entre rios",
  "parana",
  "corrientes",
  "misiones",
  "chaco",
  "formosa",
  "san juan",
  "san luis",
  "la rioja",
  "catamarca",
  "santiago del estero",
  "la pampa",
  "mar del plata",
  "bahia blanca",
  "bariloche",
  "rio cuarto",
  "villa maria",
  "carlos paz",
  "rafaela",
  "venado tuerto",
  "concordia",
  "gualeguaychu",
  "comodoro rivadavia",
  "puerto madryn",
  "trelew",
  "rawson",
  "rio gallegos",
  "ushuaia",
  "viedma",
  "cipolletti",
  "san rafael",
  "posadas",
  "tandil",
  "olavarria",
  "necochea",
  "pergamino",
];

/** Referencias que confirman que la nota incluye al AMBA. */
const AMBA_MARKERS = [
  "amba",
  "buenos aires",
  "caba",
  "conurbano",
  "porteno",
  "portenas",
  "portenos",
  "bonaerense",
  "gba",
  "area metropolitana",
  "aeroparque",
  "ezeiza",
  "nacional",
  "todo el pais",
  "pais",
];

/** Muchas calles porteñas llevan nombres de provincias: "Av. Córdoba", "Corrientes y Callao". */
const OTHER_JURISDICTION_REGEX = new RegExp(
  `(?<!(?:av|avda|avenida|calle|esquina)\\.? )(?<![\\p{L}])(?:${OTHER_JURISDICTIONS.join("|")})(?![\\p{L}])`,
  "u"
);

/** "vuelos a Córdoba y Mendoza": where a trip goes, not where the strike is. */
const DESTINATIONS = new RegExp(
  `(?<![\\p{L}])(?:a|hacia|desde) (?:(?:${OTHER_JURISDICTIONS.join("|")})(?:, | y )?)+`,
  "gu"
);

/** A strike in this many provinces is no longer a local one. */
const NATIONWIDE_PLACES = 3;

/**
 * True when the strike of a national sector happens only in one part of the
 * interior ("Bancarios de Río Cuarto paran hoy"): it says nothing about the rest.
 */
function isLocalStrike(text: string): boolean {
  const places = text.replace(DESTINATIONS, " ");
  const named = OTHER_JURISDICTIONS.filter((place) => hasTerm(places, place));
  return named.length < NATIONWIDE_PLACES && isOutsideAmba(places);
}

/** Una avenida mencionada ("desvíos en Av. Córdoba y Corrientes") indica que se habla de calles porteñas. */
const STREET_REFERENCE = /(?<![\p{L}])(?:av|avda|avenida)\.?\s/u;

/** True si la nota es de otra jurisdicción y no menciona al AMBA. */
export function isOutsideAmba(text: string): boolean {
  if (hasAnyTerm(text, AMBA_MARKERS) || STREET_REFERENCE.test(text)) return false;
  return OTHER_JURISDICTION_REGEX.test(text);
}

/**
 * Headline parts written as a question: "¿Hay paro hoy?". Many outlets drop the
 * opening "¿" ("Hay paro hoy?"), so a sentence that only ends in "?" counts too.
 */
export function questionSpans(headline: string): string[] {
  return (headline.match(/¿[^?]*\?|[^?¿.:;!¡|]+\?/g) ?? []).map(normalize);
}

function hasStrikeTerm(segment: string): boolean {
  return hasAnyTerm(segment, STRIKE_TERMS);
}

function hasStrikeSignal(segment: string): boolean {
  return hasStrikeTerm(segment) || OUTAGE_PATTERNS.some((p) => p.test(segment));
}

/** Una volanta corta sin señal de paro ("Colectivos:", "UTA:"). */
function isKicker(segment: string): boolean {
  return countWords(segment) <= 3 && !hasStrikeSignal(segment);
}

/** "paro de colectivos", "huelga en los trenes": el paro es explícitamente del sector. */
function isDirectStrikeOf(segment: string, keywords: string[]): boolean {
  return keywords.some((kw) =>
    new RegExp(
      `(?:paro|huelga|medida de fuerza)s?(?: total| parcial| general)?\\s+(?:de|en)\\s+(?:l[oa]s?\\s+)?${kw}`,
      "u"
    ).test(segment)
  );
}

/**
 * Clasifica un titular para un sector usando sólo reglas.
 * `now` define qué es "hoy" (hora de Buenos Aires). `publishedAt` is the
 * article's publication date: "hoy" and "mañana" are read from that day.
 */
export function classifyHeadline(
  headline: string,
  sector: SectorConfig,
  now: Date = new Date(),
  publishedAt: string | null = null
): Classification {
  const text = normalize(headline);
  const segments = splitSegments(text, isKicker);

  const strongKeywords = sector.strongKeywords.map(normalize);
  const weakKeywords = sector.weakKeywords.map(normalize);

  const candidates = segments
    .map((segment) => {
      const strong = findTerms(segment, strongKeywords);
      const weak = findTerms(segment, weakKeywords);
      return { segment, strong, weak };
    })
    .filter((c) => c.strong.length > 0 || c.weak.length > 0);

  if (candidates.length === 0) {
    return { verdict: "irrelevant", reason: "no menciona el sector" };
  }

  // "Paro general: la UTA no adhiere" → la frase del sector habla del paro aunque no diga "paro".
  const headlineHasStrike = hasStrikeTerm(text);
  const withSignal = candidates.filter(
    (c) =>
      hasStrikeSignal(c.segment) ||
      (headlineHasStrike && NOT_AFFECTED_PATTERNS.some((p) => p.test(c.segment)))
  );
  if (withSignal.length === 0) {
    return {
      verdict: "irrelevant",
      reason: "menciona el sector pero no un paro en la misma frase",
    };
  }

  if (sector.scope === "AMBA" ? isOutsideAmba(text) : isLocalStrike(text)) {
    return { verdict: "irrelevant", reason: "paro de otra jurisdicción" };
  }

  const strongMatches = withSignal.filter((c) => c.strong.length > 0);
  const relevant = strongMatches.length > 0 ? strongMatches : withSignal;
  const strength: MatchStrength = strongMatches.length > 0 ? "strong" : "weak";

  const goesOn = relevant.some((c) => STILL_ON_PATTERNS.some((p) => p.test(c.segment)));
  if (!goesOn && LIFTED_PATTERNS.some((p) => p.test(text))) {
    // A province lifting its part does not end a national strike.
    if (isOutsideAmba(text)) return { verdict: "irrelevant", reason: "paro levantado en otra jurisdicción" };
    const confirmed =
      strength === "strong" &&
      questionSpans(headline).length === 0 &&
      relevant.some((c) => LIFTED_PATTERNS.some((p) => p.test(c.segment.replace(VAGUE_LIFT, ""))));
    return { verdict: "lifted", strength, ...(confirmed && { confirmsLift: true }), reason: "paro levantado/suspendido" };
  }

  const direct = relevant.some((c) => isDirectStrikeOf(c.segment, [...c.strong, ...c.weak]));
  const allNotAffected = relevant.every((c) =>
    NOT_AFFECTED_PATTERNS.some((p) => p.test(c.segment))
  );
  if (allNotAffected && !direct) {
    return { verdict: "not-affected", strength, reason: "el sector funciona con normalidad" };
  }

  const onlyOutage = !headlineHasStrike;
  if (onlyOutage && hasAnyTerm(text, NON_STRIKE_CAUSES)) {
    return { verdict: "irrelevant", strength, reason: "interrupción por otra causa (no es paro)" };
  }

  // La referencia temporal se busca primero en la frase del sector y, si no hay, en todo el titular.
  const segmentTiming = resolveTiming(relevant.map((c) => c.segment).join(" | "), now, publishedAt);
  const resolved = segmentTiming.timing !== "unknown" ? segmentTiming : resolveTiming(text, now, publishedAt);
  const { timing } = resolved;

  // "¿Hay paro de colectivos hoy?": el titular pregunta, no afirma.
  const questions = questionSpans(headline);
  const onlyAsked =
    questions.length > 0 &&
    relevant.every((c) => questions.some((q) => q.includes(c.segment) || c.segment.includes(q.replace(/[¿?]/g, "").trim())));

  if (onlyAsked && (timing === "today" || timing === "unknown")) {
    return { verdict: "possible", strength, timing, reason: "titular en forma de pregunta" };
  }

  switch (timing) {
    case "future":
      return {
        verdict: "announced",
        strength,
        timing,
        ...(resolved.date !== null && { announcedFor: resolved.date }),
        reason: "paro anunciado para otro día",
      };
    case "past":
      return { verdict: "past", strength, timing, reason: "paro de otro día" };
    case "unknown":
      return { verdict: "possible", strength, timing, reason: "no indica cuándo" };
    case "today":
      return strength === "strong"
        ? { verdict: "active", strength, timing, reason: "paro del sector hoy" }
        : { verdict: "possible", strength, timing, reason: "paro hoy, sector ambiguo" };
  }
}

/** Ways an article says that a sector keeps working during someone else's strike. */
const NOT_JOINING_PATTERNS = [
  ...NOT_AFFECTED_PATTERNS,
  /con (?:total |absoluta |plena )?normalidad/u,
  /(?<![\p{L}])no (?:se )?(?:adhier|adhir|adherir|acat|plieg|plegar|suma)/u,
  /(?<![\p{L}])no (?:parar|detener|paralizar|interrumpir|suspender)/u,
  /(?:mantener|mantendr)\p{L}* (?:el |los )?servicios?/u,
  /(?:colectivos|trenes|subtes) (?:funcionen|circulen)/u,
  /sin (?:interrupciones|adhesion|cambios)/u,
  /(?<![\p{L}])no (?:se )?(?:ver|estar|ser)an? afectad/u,
];

const STRIKE_IN_BODY =
  /(?<![\p{L}])(?:paros?|huelgas?|sin servicio|medidas? de fuerza|no funcionan?|adhier\p{L}*|adhir\p{L}*)(?![\p{L}])/u;

/** "Cómo afecta el paro a los trenes": it introduces the topic, it does not say that trains stop. */
const INTRODUCES_TOPIC = /(?<![\p{L}])(?:como|cuales|que (?:pasa|servicios|lineas|transportes?))(?![\p{L}])/u;

/** The government demanding minimum service proves neither that a sector stops nor that it works. */
const DEMANDS_SERVICE = /(?<![\p{L}])(?:intim|exig)\p{L}*|(?:servicios?|prestacion(?:es)?) minim[oa]s?/u;

/** Sentences, split again where they contrast one sector with another ("..., mientras que los subtes..."). */
const CLAUSE_SEPARATORS = /[.;!?¿¡]+|,?\s(?:mientras(?: que)?|pero|aunque|sin embargo|en cambio)\s/u;

/**
 * Para sectores de transporte con coincidencia débil ("paro de transporte hoy"):
 * confirma con el cuerpo de la nota que el sector está afectado. One clause has
 * to say that the sector stops, and none may say that it keeps working.
 */
export function bodyConfirmsSector(body: string, sector: SectorConfig): boolean {
  const keywords = sector.strongKeywords.map(normalize);
  const clauses = normalize(body)
    .split(CLAUSE_SEPARATORS)
    .filter((clause) => hasAnyTerm(clause, keywords) && !DEMANDS_SERVICE.test(clause));

  if (clauses.some((clause) => NOT_JOINING_PATTERNS.some((p) => p.test(clause)))) return false;
  return clauses.some((clause) => STRIKE_IN_BODY.test(clause) && !INTRODUCES_TOPIC.test(clause));
}
