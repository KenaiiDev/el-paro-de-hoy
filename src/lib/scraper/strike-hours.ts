import type { SectorConfig } from "@/lib/sectors";
import type { LineHours, StrikeHours } from "@/types/strike";
import { isOutsideAmba } from "./classifier";
import { removeRelatedSections } from "./line-extractor";
import { hasAnyTerm, normalize, stripDiacritics } from "./text";
import { resolveTiming } from "./timing";

const DAY_MINUTES = 24 * 60;

const TIME = String.raw`(\d{1,2})(?:[:.](\d{2}))?`;
/** What follows two numbers that are not a time: "entre 10 y 14 estaciones", "de 10 a 14 de enero". */
const NOT_A_TIME = String.raw`(?![\d%]|[:./]\d|\s*(?:%|por ciento|de [a-z]+|estaciones|lineas|vuelos|dias|anos|minutos|personas|mil|millones|pesos))`;
/** "de 11 a 12", "entre las 13 y las 17", "desde las 10 hasta las 14". */
const RANGE = new RegExp(
  String.raw`(?<![\p{L}\d])(?:de|desde|entre|a partir de)\s+(?:las\s+)?${TIME}(?:\s*(?:hs?|horas))?\s*,?\s+(?:a|y|hasta|y hasta)\s+(?:las\s+)?${TIME}${NOT_A_TIME}`,
  "giu"
);
const ALL_DAY = /(?<![\p{L}])(?:paro|huelga|medida de fuerza|cese)(?: \p{L}+){0,2} (?:de|por) 24 horas/u;

const STOPS =
  /(?<![\p{L}])(?:paros?|huelga|medidas?|cese|sin servicio|no funciona|interrup|interrump|fren|deten|deteni|suspend|paraliz)/u;
/** When the public is served is the opposite of when the strike is. */
const OPENING_HOURS = /(?<![\p{L}])(?:atend|atienden|atencion|abren|abrir|abiert|servicios? minim)/u;
const ONLY_DISCUSSED = /(?<![\p{L}])(?:reclam|exig|evalu|analiz|pid|podria|amenaz)/u;
const STAGGERED = /(?<![\p{L}])(?:escalonad|por turnos|rotativ)/u;
const CGT = /(?<![\p{L}])(?:cgt|confederacion general del trabajo)(?![\p{L}])/u;

/** Sentences and the parts that contrast one strike with another. A dot inside a time does not split. */
const CLAUSE_SEPARATORS = /\.(?!\d)|(?:cronograma|esquema|siguiente)\s*:|[;!?¿¡*•\n]|,?\s(?:mientras(?: que)?|pero|aunque|por lo que|en cambio)\s/iu;

/** Uppercase on purpose: "la a" is not a line. */
const SUBWAY_LINE = /(?<![\p{L}])(?:[Ll][ií]neas?|[Ll]as?|[Yy]|,)\s+([A-EH])(?![\p{L}])|(?<![\p{L}])([Pp]remetro)(?![\p{L}])/gu;
const SUBWAY_ORDER = ["Subte A", "Subte B", "Subte C", "Subte D", "Subte E", "Subte H", "Premetro"];

interface Range {
  from: number;
  to: number;
}

interface Found extends Range {
  start: number;
  end: number;
}

function rangesIn(text: string): Found[] {
  return [...text.matchAll(RANGE)].flatMap((m) => {
    const from = Number(m[1]) * 60 + Number(m[2] ?? 0);
    const to = Number(m[3]) * 60 + Number(m[4] ?? 0);
    if (from >= to || to > DAY_MINUTES) return [];
    return [{ from, to, start: m.index, end: m.index + m[0].length }];
  });
}

function splitClauses(text: string): string[] {
  // Lists lose their line breaks in the page text: "…las 11 y las 12Línea B y C: …".
  return removeRelatedSections(stripDiacritics(text))
    .replace(/(\d)(?=\p{Lu})/gu, "$1. ")
    .split(CLAUSE_SEPARATORS)
    .map((c) => c.trim())
    .filter(Boolean);
}

/**
 * Pairs each range with its lines inside one clause. Lines come before their
 * range ("la B y la C, de 12 a 13") or after it ("De 12 a 13: líneas B y C");
 * whichever opens the clause tells how the rest is written.
 */
function lineHoursIn(clause: string): LineHours[] {
  if (STAGGERED.test(normalize(clause))) return [];
  const ranges = rangesIn(clause);
  const lines = [...clause.matchAll(SUBWAY_LINE)].map((m) => ({ line: m[1] ? `Subte ${m[1]}` : "Premetro", at: m.index }));
  if (ranges.length === 0 || lines.length === 0) return [];

  const linesFirst = lines[0].at < ranges[0].start;
  return ranges.flatMap(({ from, to, start }, i) => {
    const after = linesFirst ? (ranges[i - 1]?.end ?? 0) : start;
    const before = linesFirst ? start : (ranges[i + 1]?.start ?? Infinity);
    return lines.filter(({ at }) => at >= after && at < before).map(({ line }) => ({ line, from, to }));
  });
}

function subwaySchedule(clauses: string[]): LineHours[] {
  const byLine = new Map<string, LineHours>();
  for (const found of clauses.flatMap(lineHoursIn)) if (!byLine.has(found.line)) byLine.set(found.line, found);
  return SUBWAY_ORDER.flatMap((line) => byLine.get(line) ?? []);
}

/**
 * When the strike is, according to one article. A clause only counts if it names
 * the sector (or the CGT, for a general strike) and says that it stops: the same
 * article often gives the hours of several strikes and the opening hours too.
 */
export function extractStrikeHours(
  text: string,
  scope: SectorConfig | "general",
  now: Date = new Date(),
  publishedAt: string | null = null
): StrikeHours | undefined {
  const keywords = scope === "general" ? [] : scope.strongKeywords.map(normalize);
  const clauses = splitClauses(text).filter((clause) => {
    const plain = normalize(clause);
    const { timing } = resolveTiming(plain, now, publishedAt);
    return timing !== "past" && timing !== "future" && !isOutsideAmba(plain) && !ONLY_DISCUSSED.test(plain);
  });

  if (scope !== "general" && scope.kind === "subway") {
    const lines = subwaySchedule(clauses);
    if (lines.length > 1) {
      const from = Math.min(...lines.map((l) => l.from));
      const to = Math.max(...lines.map((l) => l.to));
      const staggered = lines.some((l) => l.from !== from || l.to !== to);
      return { from, to, ...(staggered && { staggered: true as const }), lines };
    }
  }

  for (const clause of clauses) {
    const plain = normalize(clause);
    const isAbout = scope === "general" ? CGT.test(plain) : hasAnyTerm(plain, keywords) && !CGT.test(plain);
    if (!isAbout || !STOPS.test(plain) || OPENING_HOURS.test(plain)) continue;
    const [range] = rangesIn(clause);
    if (range) return { from: range.from, to: range.to, ...(STAGGERED.test(plain) && { staggered: true as const }) };
    if (ALL_DAY.test(plain)) return { from: 0, to: DAY_MINUTES };
  }
  return undefined;
}

export interface HoursSource {
  outlet: string;
  hours: StrikeHours;
}

/** The hours that most outlets give, or undefined when they contradict each other without a majority. */
export function agreeOnHours(sources: HoursSource[]): StrikeHours | undefined {
  const groups = new Map<string, HoursSource[]>();
  for (const source of sources) {
    const key = `${source.hours.from}-${source.hours.to}`;
    groups.set(key, [...(groups.get(key) ?? []), source]);
  }
  const ranked = [...groups.values()]
    .map((group) => ({ group, outlets: new Set(group.map((s) => s.outlet)).size }))
    .sort((a, b) => b.outlets - a.outlets);
  if (ranked.length === 0 || ranked[0].outlets === ranked[1]?.outlets) return undefined;

  const fullest = ranked[0].group
    .map((s) => s.hours)
    .reduce((best, hours) => ((hours.lines?.length ?? 0) > (best.lines?.length ?? 0) ? hours : best));
  return { ...fullest, outlets: ranked[0].outlets };
}
