import type { SectorConfig } from "@/lib/sectors";
import type { SectorStatus } from "@/types/strike";
import { isAnnounced, sectorState } from "@/lib/status-summary";
import { affectedText, endText, formatAnnouncedDate, hoursText, scheduleText } from "@/lib/strike-copy";
import { Source } from "./Source";

interface SectorListProps {
  /** Sectors in display order: strikes first, then announcements, then the rest. */
  sectors: readonly SectorConfig[];
  statusOf: (id: SectorConfig["id"]) => SectorStatus | undefined;
  now: Date;
}

function StatusLabel({ status, now }: { status: SectorStatus | undefined; now: Date }) {
  const state = sectorState(status, now);
  if (state === "strike") return <span className="text-strike">Paro</span>;
  if (state === "over") return <span>Terminó</span>;
  if (isAnnounced(status)) return <span>Anunciado</span>;
  if (state === "clear") return <span className="text-calm">Sin novedades</span>;
  return <span className="text-ink/70">Sin datos</span>;
}

export function SectorList({ sectors, statusOf, now }: SectorListProps) {
  return (
    <section aria-labelledby="sectors-title" className="pb-12">
      <h2 id="sectors-title" className="border-b-2 border-ink pb-2 text-lg font-bold uppercase tracking-wide">
        Estado por sector
      </h2>
      <ul className="grid sm:grid-cols-2 sm:gap-x-10">
        {sectors.map((sector) => {
          const status = statusOf(sector.id);
          const hours = status?.isStrikeActive ? status.hours : undefined;
          const isOver = sectorState(status, now) === "over";
          const affected = status?.isStrikeActive && !isOver ? ((hours && scheduleText(hours)) ?? affectedText(sector, status)) : undefined;
          const announced = isAnnounced(status) ? status?.announced : undefined;
          return (
            <li key={sector.id} className="border-b border-ink/15 py-3">
              <div className="flex items-baseline justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xl font-bold leading-tight">{sector.name}</p>
                  <p className="text-sm text-ink/75">{sector.scope}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-base font-bold uppercase tracking-wide">
                    <StatusLabel status={status} now={now} />
                  </p>
                  {hours && <p className="text-sm">{isOver ? endText(hours) : hoursText(hours)}</p>}
                  {announced && <p className="text-sm first-letter:uppercase">{formatAnnouncedDate(announced.date)}</p>}
                </div>
              </div>
              {affected && <p className="mt-1 text-base">{affected}</p>}
              {status?.isStrikeActive && (
                <Source headline={status.headline} url={status.sourceUrl} className="mt-1 text-sm" />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
