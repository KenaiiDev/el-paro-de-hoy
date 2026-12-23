import type { SectorConfig } from "@/lib/sectors";
import type { SectorStatus } from "@/types/strike";

/**
 * What a sector card can honestly say. "clear" means that no strike was found in
 * the news, not that the service runs normally; "unknown" means there is no data.
 */
export type SectorState = "strike" | "clear" | "unknown";

export function sectorState(status: SectorStatus | undefined): SectorState {
  if (!status) return "unknown";
  return status.isStrikeActive ? "strike" : "clear";
}

/** A strike announced for a later day. A sector already on strike shows today's strike instead. */
export function isAnnounced(status: SectorStatus | undefined): boolean {
  return status !== undefined && !status.isStrikeActive && status.announced !== undefined;
}

export interface TodaySummary {
  kind: "strike" | "clear" | "unknown";
  title: string;
  /** What the answer cannot promise. Only present when no strike was found. */
  caveat?: string;
  /** Mentions the strikes announced for the coming days, if any. */
  note?: string;
}

const listFormat = new Intl.ListFormat("es", { style: "long", type: "conjunction" });

function announcedNote(count: number): string | undefined {
  if (count === 0) return undefined;
  return count === 1
    ? "1 paro anunciado para los próximos días"
    : `${count} paros anunciados para los próximos días`;
}

function clearCaveat(withoutData: readonly SectorConfig[]): string {
  const caveat = "Buscamos en las noticias: puede haber paros que no detectamos.";
  if (withoutData.length === 0) return caveat;
  return `${caveat} Sin datos de: ${listFormat.format(withoutData.map((s) => s.name))}.`;
}

/** The answer to "¿Hay paro hoy?", naming the sectors on strike in display order. */
export function summarizeToday(
  sectors: readonly SectorConfig[],
  statuses: readonly SectorStatus[]
): TodaySummary {
  const byId = new Map(statuses.map((s) => [s.id, s]));
  const onStrike = sectors.filter((s) => byId.get(s.id)?.isStrikeActive).map((s) => s.name);
  const note = announcedNote(sectors.filter((s) => isAnnounced(byId.get(s.id))).length);
  const withNote = (summary: TodaySummary): TodaySummary => (note ? { ...summary, note } : summary);

  if (onStrike.length > 0) {
    return withNote({ kind: "strike", title: `Sí, hay paro en ${listFormat.format(onStrike)}` });
  }
  if (statuses.length === 0) return { kind: "unknown", title: "Todavía no hay datos de hoy" };
  return withNote({
    kind: "clear",
    title: "No encontramos paros confirmados para hoy",
    caveat: clearCaveat(sectors.filter((s) => !byId.has(s.id))),
  });
}

/** Strikes first, then announcements, then the rest; sector order is kept inside each group. */
export function orderSectors<T extends SectorConfig>(
  sectors: readonly T[],
  statuses: readonly SectorStatus[]
): T[] {
  const byId = new Map(statuses.map((s) => [s.id, s]));
  const rank = (sector: T) => {
    const status = byId.get(sector.id);
    if (status?.isStrikeActive) return 0;
    return isAnnounced(status) ? 1 : 2;
  };
  return [...sectors].sort((a, b) => rank(a) - rank(b));
}
