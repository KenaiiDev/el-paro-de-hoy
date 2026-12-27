import type { SectorConfig } from "@/lib/sectors";
import { addDays, toBuenosAiresDate, toIsoDate } from "@/lib/time";
import type { SectorStatus, StrikeHours, StrikeScope } from "@/types/strike";

const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** `YYYY-MM-DD` → "viernes 18/12". */
export function formatAnnouncedDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return `${WEEKDAYS[weekday]} ${day}/${month}`;
}

/** Like `formatAnnouncedDate`, but says when that day is tomorrow: "mañana viernes 18/12". */
export function formatUpcomingDate(iso: string, now: Date = new Date()): string {
  const tomorrow = toIsoDate(addDays(toBuenosAiresDate(now), 1));
  return iso === tomorrow ? `mañana ${formatAnnouncedDate(iso)}` : formatAnnouncedDate(iso);
}

const STRIKE_TITLES: Record<StrikeScope, string> = {
  general: "Paro general",
  subte: "Paro de subtes",
  tren: "Paro de trenes",
  colectivo: "Paro de colectivos",
  aeronautic: "Paro aeronáutico",
  education: "Paro docente",
  health: "Paro en salud",
  "public-admin": "Paro estatal",
  banking: "Paro bancario",
  logistics: "Paro de recolección",
  justice: "Paro judicial",
};

/** Headline for a strike, as a newspaper would print it. */
export function strikeTitle(id: StrikeScope): string {
  return STRIKE_TITLES[id];
}

const listFormat = new Intl.ListFormat("es", { style: "long", type: "conjunction" });

/** "Líneas: A, B y D", or undefined when no affected items were found. */
export function affectedText(sector: SectorConfig, status: SectorStatus): string | undefined {
  const items = status.affectedLines;
  if (items.length === 0) return undefined;
  const label = items.length === 1 ? sector.affectedLabelOne : sector.affectedLabel;
  return `${label.charAt(0).toUpperCase()}${label.slice(1)}: ${listFormat.format(items)}`;
}

/** 660 → "11", 690 → "11:30". */
function formatTime(minutes: number): string {
  const rest = minutes % 60;
  const hour = String(Math.floor(minutes / 60));
  return rest === 0 ? hour : `${hour}:${String(rest).padStart(2, "0")}`;
}

/** "De 11 a 15, escalonado", or "Todo el día". */
export function hoursText({ from, to, staggered }: StrikeHours): string {
  if (from === 0 && to === 24 * 60) return "Todo el día";
  return `De ${formatTime(from)} a ${formatTime(to)}${staggered ? ", escalonado" : ""}`;
}

/** "a las 15": when the strike ended, going by the hours announced. */
export function endText({ to }: StrikeHours): string {
  return `a las ${formatTime(to)}`;
}

/** "D y H: 11 a 12 · B y C: 12 a 13", with turns that do not break across lines, or undefined when every line stops at the same time. */
export function scheduleText({ staggered, lines }: StrikeHours): string | undefined {
  if (!staggered || !lines) return undefined;
  const turns = new Map<string, string[]>();
  for (const { line, from, to } of [...lines].sort((a, b) => a.from - b.from || a.to - b.to)) {
    const turn = `${formatTime(from)} a ${formatTime(to)}`;
    turns.set(turn, [...(turns.get(turn) ?? []), line.replace("Subte ", "")]);
  }
  return [...turns].map(([turn, names]) => `${listFormat.format(names)}: ${turn}`.replaceAll(" ", "\u00a0")).join(" · ");
}
