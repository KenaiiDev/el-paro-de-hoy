import type { SectorConfig } from "@/lib/sectors";
import type { GeneralStrike, SectorStatus } from "@/types/strike";

/**
 * What a sector card can honestly say. "clear" means that no strike was found in
 * the news, not that the service runs normally; "unknown" means there is no data.
 */
export type SectorState = "strike" | "clear" | "unknown";

export function sectorState(status: SectorStatus | undefined): SectorState {
  if (!status) return "unknown";
  return status.isStrikeActive ? "strike" : "clear";
}

/** A strike announced for a later day. One that is already on shows today's strike instead. */
export function isAnnounced(status: Pick<SectorStatus, "isStrikeActive" | "announced"> | undefined): boolean {
  return status !== undefined && !status.isStrikeActive && status.announced !== undefined;
}

export interface TodaySummary {
  kind: "strike" | "clear" | "unknown";
  title: string;
  /** What the answer cannot promise, or which sectors a general strike is known to affect. */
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
  const caveat = "Puede haber paros que no detectamos.";
  if (withoutData.length === 0) return caveat;
  return `${caveat} Sin datos de: ${listFormat.format(withoutData.map((s) => s.name))}.`;
}

/**
 * The answer to "¿Hay paro hoy?", naming the sectors on strike in display order.
 * A general strike comes first, but only the sectors confirmed on their own are named.
 */
export function summarizeToday(
  sectors: readonly SectorConfig[],
  statuses: readonly SectorStatus[],
  general?: GeneralStrike
): TodaySummary {
  const byId = new Map(statuses.map((s) => [s.id, s]));
  const onStrike = sectors.filter((s) => byId.get(s.id)?.isStrikeActive).map((s) => s.name);
  const announcedCount = sectors.filter((s) => isAnnounced(byId.get(s.id))).length + (isAnnounced(general) ? 1 : 0);
  const note = announcedNote(announcedCount);
  const withNote = (summary: TodaySummary): TodaySummary => (note ? { ...summary, note } : summary);

  if (general?.isStrikeActive) {
    return withNote({
      kind: "strike",
      title: "Hoy hay paro general",
      caveat:
        onStrike.length > 0
          ? `Sectores confirmados: ${listFormat.format(onStrike)}.`
          : "Todavía no confirmamos qué servicios afecta.",
    });
  }
  if (onStrike.length > 0) {
    return withNote({ kind: "strike", title: `Sí, hay paro en ${listFormat.format(onStrike)}` });
  }
  if (statuses.length === 0) return { kind: "unknown", title: "Todavía no hay datos de hoy" };
  return withNote({
    kind: "clear",
    title: "No encontramos paros hoy",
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
