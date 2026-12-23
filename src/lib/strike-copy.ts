import type { SectorConfig } from "@/lib/sectors";
import type { SectorStatus, StrikeScope } from "@/types/strike";

const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** `YYYY-MM-DD` → "viernes 18/12". */
export function formatAnnouncedDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return `${WEEKDAYS[weekday]} ${day}/${month}`;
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
