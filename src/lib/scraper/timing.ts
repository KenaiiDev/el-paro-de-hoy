import { CalendarDate, addDays, toBuenosAiresDate, toIsoDate } from "@/lib/time";

/**
 * Cuándo ocurre lo que describe un titular, relativo a "hoy" en Buenos Aires.
 * - today:   hoy (o en curso)
 * - future:  mañana, próximo lunes, una fecha posterior, otro día de la semana
 * - past:    ayer, una fecha anterior
 * - unknown: no hay referencias temporales
 */
export type Timing = "today" | "future" | "past" | "unknown";

/** A timing and, when the text names it, the day it refers to as `YYYY-MM-DD`. */
export interface ResolvedTiming {
  timing: Timing;
  date: string | null;
}

const WEEKDAYS = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];

const MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "(?:septiembre|setiembre)",
  "octubre",
  "noviembre",
  "diciembre",
];

const WORD = (pattern: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, "u");

const TODAY_PATTERNS = [
  WORD("hoy"),
  WORD("esta (?:manana|tarde|noche)"),
  WORD("en este momento"),
  WORD("ahora"),
  WORD("en vivo"),
  WORD("minuto a minuto"),
  WORD("en curso"),
  WORD("rige"),
  WORD("arranco|comenzo|empezo"),
];

/** "mañana" como día siguiente, no "esta mañana" / "por la mañana". */
const TOMORROW = WORD("(?<!(?:esta|la|una|cada|toda) )manana");

const FUTURE_PATTERNS = [
  TOMORROW,
  WORD("proxim[oa]s?"),
  WORD("(?:la )?semana que viene"),
  WORD("que viene"),
  WORD("a partir del?"),
];

const ANNOUNCEMENT_PATTERNS = [
  WORD("anunci(?:a|an|o|aron)"),
  WORD("convoc(?:a|an|o|aron)"),
  WORD("lanz(?:a|an|o|aron)"),
  WORD("amenaz(?:a|an|o|aron)"),
  WORD("evalu(?:a|an)"),
  WORD("analiz(?:a|an)"),
  WORD("advierte|advierten"),
  WORD("ultimatum"),
];

const PAST_PATTERNS = [
  WORD("ayer"),
  WORD("anoche"),
  WORD("hubo"),
  WORD("(?:tras|luego de|despues de)(?: el| la)? (?:paro|huelga|medida)"),
  WORD("pasado"),
];

const MONTH_DATE = new RegExp(
  `(?<!\\p{N})(\\d{1,2}) de (${MONTHS.join("|")})(?![\\p{L}])`,
  "u"
);
const NUMERIC_DATE = /(?<!\d)(\d{1,2})\/(\d{1,2})(?!\d)/;

function monthIndex(name: string): number {
  return MONTHS.findIndex((m) => new RegExp(`^${m}$`).test(name)) + 1;
}

function daysBetween(from: CalendarDate, to: CalendarDate): number {
  return Math.round(
    (Date.UTC(to.year, to.month - 1, to.day) - Date.UTC(from.year, from.month - 1, from.day)) / 86_400_000
  );
}

/** Where a referenced day falls relative to today. */
function timingOf(target: CalendarDate, today: CalendarDate): Timing {
  const diff = daysBetween(today, target);
  if (diff === 0) return "today";
  return diff > 0 ? "future" : "past";
}

function resolvedAt(target: CalendarDate, today: CalendarDate): ResolvedTiming {
  return { timing: timingOf(target, today), date: toIsoDate(target) };
}

/** Several referenced days ("martes y jueves"): today wins, then the nearest later day, then the latest earlier one. */
function resolvedAtAny(targets: CalendarDate[], today: CalendarDate): ResolvedTiming | null {
  if (targets.length === 0) return null;
  const ascending = [...targets].sort((a, b) => daysBetween(b, a));
  const pick =
    ascending.find((t) => timingOf(t, today) === "today") ??
    ascending.find((t) => timingOf(t, today) === "future") ??
    ascending[ascending.length - 1];
  return resolvedAt(pick, today);
}

/** A timing without a known day ("próximo mes", "anunció un paro"). */
const undated = (timing: Timing): ResolvedTiming => ({ timing, date: null });

/** Diferencia en días entre una fecha (día/mes sin año) y `anchor`, tomando el año más cercano. */
function diffInDays(anchor: CalendarDate, day: number, month: number): number | null {
  if (day < 1 || day > 31 || month < 1 || month > 12) return null;
  const base = Date.UTC(anchor.year, anchor.month - 1, anchor.day);
  const candidates = [-1, 0, 1].map((dy) =>
    Math.round((Date.UTC(anchor.year + dy, month - 1, day) - base) / 86_400_000)
  );
  return candidates.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
}

function explicitDate(text: string, anchor: CalendarDate): CalendarDate | null {
  const monthMatch = text.match(MONTH_DATE);
  const numericMatch = text.match(NUMERIC_DATE);

  let diff: number | null = null;
  if (monthMatch) diff = diffInDays(anchor, Number(monthMatch[1]), monthIndex(monthMatch[2]));
  else if (numericMatch) diff = diffInDays(anchor, Number(numericMatch[1]), Number(numericMatch[2]));

  return diff === null ? null : addDays(anchor, diff);
}

/** First occurrence of a weekday on or after `anchor`. */
function nextWeekday(anchor: CalendarDate, weekday: number): CalendarDate {
  return addDays(anchor, (weekday - anchor.weekday + 7) % 7);
}

/** Days named in the text, resolved from `anchor`; "próximo jueves" on a Thursday is skipped. */
function weekdayTargets(text: string, anchor: CalendarDate): CalendarDate[] {
  const anchorName = WEEKDAYS[anchor.weekday];
  const qualifiedAway = WORD(
    `(?:proximo|otro) ${anchorName}|${anchorName} (?:pasado|que viene|proximo)`
  ).test(text);

  return WEEKDAYS.flatMap((name, index) => {
    if (!WORD(name).test(text)) return [];
    if (index === anchor.weekday && qualifiedAway) return [];
    return [nextWeekday(anchor, index)];
  });
}

/** "para mañana", "para el lunes": referencias a futuro que pesan más que un "hoy" suelto. */
function strongFutureReference(text: string, anchor: CalendarDate): CalendarDate | null {
  const otherDays = WEEKDAYS.filter((_, i) => i !== anchor.weekday).join("|");
  const match = text.match(WORD(`(?:para|desde) (?:el |este )?(manana|${otherDays})`));
  if (!match) return null;
  return match[1] === "manana" ? addDays(anchor, 1) : nextWeekday(anchor, WEEKDAYS.indexOf(match[1]));
}

/**
 * The day "hoy" and "mañana" refer to: the article's publication day (Buenos
 * Aires), or today when it is unknown or later than today.
 */
function anchorDate(today: CalendarDate, publishedAt: string | null): CalendarDate {
  if (publishedAt === null) return today;
  const published = new Date(publishedAt);
  if (Number.isNaN(published.getTime())) return today;
  const date = toBuenosAiresDate(published);
  return daysBetween(today, date) < 0 ? date : today;
}

/**
 * `text` debe estar normalizado. Relative words ("hoy", "mañana", weekdays)
 * are read from the day the article was published, so an older announcement
 * still says whether the strike is today.
 */
export function detectTiming(
  text: string,
  now: Date = new Date(),
  publishedAt: string | null = null
): Timing {
  return resolveTiming(text, now, publishedAt).timing;
}

/** Like `detectTiming`, plus the day the text refers to when it names one. */
export function resolveTiming(
  text: string,
  now: Date = new Date(),
  publishedAt: string | null = null
): ResolvedTiming {
  const today = toBuenosAiresDate(now);
  const anchor = anchorDate(today, publishedAt);
  const tomorrow = addDays(anchor, 1);

  // Una fecha explícita es la señal más fuerte ("paro el 27 de noviembre").
  const date = explicitDate(text, anchor);
  const byDate = date ? resolvedAt(date, today) : null;
  if (byDate && byDate.timing !== "today") return byDate;

  const strongFuture = strongFutureReference(text, anchor);
  if (strongFuture) return resolvedAt(strongFuture, today);

  if (byDate) return byDate;
  if (TODAY_PATTERNS.some((p) => p.test(text))) {
    // "paro hoy y mañana" published yesterday is still a strike today.
    return resolvedAtAny(TOMORROW.test(text) ? [anchor, tomorrow] : [anchor], today) as ResolvedTiming;
  }

  const byWeekday = resolvedAtAny(weekdayTargets(text, anchor), today);
  if (byWeekday) return byWeekday;

  if (TOMORROW.test(text)) return resolvedAt(tomorrow, today);
  if (FUTURE_PATTERNS.some((p) => p.test(text))) return undated("future");
  if (PAST_PATTERNS.some((p) => p.test(text))) return undated("past");
  if (ANNOUNCEMENT_PATTERNS.some((p) => p.test(text))) return undated("future");

  return undated("unknown");
}
