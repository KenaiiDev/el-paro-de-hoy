import type { SectorConfig } from "@/lib/sectors";
import { strikeTitle } from "@/lib/strike-copy";
import { isStrikeOver } from "@/lib/strike-day";
import type { AnnouncedStrike, GeneralStrike, SectorStatus, StrikeScope } from "@/types/strike";

/**
 * What a sector card can honestly say. "clear" means that no strike was found in
 * the news, not that the service runs normally; "over" that today's strike ended; "unknown" means there is no data.
 */
export type SectorState = "strike" | "over" | "clear" | "unknown";

export function sectorState(status: SectorStatus | undefined, now: Date = new Date()): SectorState {
  if (!status) return "unknown";
  if (isStrikeOver(status, now)) return "over";
  return status.isStrikeActive ? "strike" : "clear";
}

/** A strike announced for a later day. One that is already on shows today's strike instead. */
export function isAnnounced(status: Pick<SectorStatus, "isStrikeActive" | "announced"> | undefined): boolean {
  return status !== undefined && !status.isStrikeActive && status.announced !== undefined;
}

export interface TodaySummary {
  kind: "strike" | "over" | "clear" | "unknown";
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
  general?: GeneralStrike,
  now: Date = new Date()
): TodaySummary {
  const byId = new Map(statuses.map((s) => [s.id, s]));
  const hadStrike = sectors.filter((s) => byId.get(s.id)?.isStrikeActive).map((s) => s.name);
  const onStrike = sectors.filter((s) => sectorState(byId.get(s.id), now) === "strike").map((s) => s.name);
  const announcedCount = sectors.filter((s) => isAnnounced(byId.get(s.id))).length + (isAnnounced(general) ? 1 : 0);
  const note = announcedNote(announcedCount);
  const withNote = (summary: TodaySummary): TodaySummary => (note ? { ...summary, note } : summary);

  if (general?.isStrikeActive && !isStrikeOver(general, now)) {
    return withNote({
      kind: "strike",
      title: "Hoy hay paro general",
      caveat:
        hadStrike.length > 0
          ? `Sectores confirmados: ${listFormat.format(hadStrike)}.`
          : "Todavía no confirmamos qué servicios afecta.",
    });
  }
  if (onStrike.length > 0) {
    return withNote({ kind: "strike", title: `Sí, hay paro en ${listFormat.format(onStrike)}` });
  }
  if (general?.isStrikeActive || hadStrike.length > 0) {
    return withNote({
      kind: "over",
      title: general?.isStrikeActive ? "Terminó el paro general" : `Terminó el paro en ${listFormat.format(hadStrike)}`,
      caveat: "Según el horario anunciado. Puede haber demoras.",
    });
  }
  if (statuses.length === 0) return { kind: "unknown", title: "Todavía no hay datos de hoy" };
  return withNote({
    kind: "clear",
    title: "No encontramos paros hoy",
    caveat: clearCaveat(sectors.filter((s) => !byId.has(s.id))),
  });
}

export interface ScheduledStrike {
  id: StrikeScope;
  name: string;
  announced: AnnouncedStrike;
}

/**
 * Every strike announced for a later day, the general one first. Unlike
 * `isAnnounced`, it keeps those of a sector on strike today: it stops again.
 */
export function scheduledStrikes(
  sectors: readonly SectorConfig[],
  statuses: readonly SectorStatus[],
  general?: GeneralStrike
): ScheduledStrike[] {
  const byId = new Map(statuses.map((s) => [s.id, s]));
  const ofSectors = sectors.flatMap(({ id, name }) => {
    const announced = byId.get(id)?.announced;
    return announced ? [{ id, name, announced }] : [];
  });
  if (!general?.announced) return ofSectors;
  return [{ id: general.id, name: strikeTitle(general.id), announced: general.announced }, ...ofSectors];
}

/** Strikes first, then the ones that ended today, announcements and the rest; sector order is kept inside each group. */
export function orderSectors<T extends SectorConfig>(
  sectors: readonly T[],
  statuses: readonly SectorStatus[],
  now: Date = new Date()
): T[] {
  const byId = new Map(statuses.map((s) => [s.id, s]));
  const rank = (sector: T) => {
    const status = byId.get(sector.id);
    if (status?.isStrikeActive) return isStrikeOver(status, now) ? 1 : 0;
    return isAnnounced(status) ? 2 : 3;
  };
  return [...sectors].sort((a, b) => rank(a) - rank(b));
}
