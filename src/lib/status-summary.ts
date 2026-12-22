import type { SectorConfig } from "@/lib/sectors";
import type { SectorStatus } from "@/types/strike";

/** What a sector card can honestly say: no data is not the same as no strike. */
export type SectorState = "strike" | "normal" | "unknown";

export function sectorState(status: SectorStatus | undefined): SectorState {
  if (!status) return "unknown";
  return status.isStrikeActive ? "strike" : "normal";
}

export interface TodaySummary {
  kind: "strike" | "clear" | "unknown";
  title: string;
}

const listFormat = new Intl.ListFormat("es", { style: "long", type: "conjunction" });

/** The direct answer to "¿Hay paro hoy?", naming the sectors on strike in display order. */
export function summarizeToday(
  sectors: readonly SectorConfig[],
  statuses: readonly SectorStatus[]
): TodaySummary {
  const byId = new Map(statuses.map((s) => [s.id, s]));
  const onStrike = sectors.filter((s) => byId.get(s.id)?.isStrikeActive).map((s) => s.name);

  if (onStrike.length > 0) {
    return { kind: "strike", title: `Sí, hay paro en ${listFormat.format(onStrike)}` };
  }
  if (statuses.length === 0) return { kind: "unknown", title: "Todavía no hay datos de hoy" };
  return { kind: "clear", title: "No, hoy no hay paros" };
}
