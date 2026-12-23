import type { SectorConfig } from "@/lib/sectors";
import type { SectorStatus } from "@/types/strike";
import { isAnnounced, orderSectors, summarizeToday } from "@/lib/status-summary";
import { AnswerBand } from "./AnswerBand";
import { LastSync } from "./LastSync";
import { NotificationSignup } from "./NotificationSignup";
import { ScheduledStrikes } from "./ScheduledStrikes";
import { SectorList } from "./SectorList";

interface StrikeDashboardProps {
  sectors: readonly SectorConfig[];
  statuses: SectorStatus[];
  lastUpdate: string | undefined;
  /** Today in Buenos Aires, e.g. "martes, 22 de diciembre de 2026". */
  dateline: string;
  /** Null when push notifications are not configured. */
  pushPublicKey: string | null;
}

export function StrikeDashboard({ sectors, statuses, lastUpdate, dateline, pushPublicKey }: StrikeDashboardProps) {
  const byId = new Map(statuses.map((s) => [s.id, s]));
  const statusOf = (id: SectorConfig["id"]) => byId.get(id);
  const ordered = orderSectors(sectors, statuses);

  const onStrike = ordered.flatMap((sector) => {
    const status = statusOf(sector.id);
    return status?.isStrikeActive ? [{ sector, status }] : [];
  });
  const scheduled = ordered.flatMap((sector) => {
    const status = statusOf(sector.id);
    return isAnnounced(status) && status?.announced ? [{ sector, announced: status.announced }] : [];
  });
  const unknown = sectors.filter((s) => !statusOf(s.id));

  return (
    <>
      <header className="border-b-[3px] border-double border-ink">
        <div className="mx-auto flex max-w-5xl flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3 sm:px-6">
          <p className="text-2xl font-bold italic tracking-tight">¿Hay paro?</p>
          <p className="text-sm">
            <span className="inline-block first-letter:uppercase">{dateline}</span> · <LastSync timestamp={lastUpdate} />
          </p>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 sm:px-6">
        {/* Both columns end at the same height, except while the sector form is open: it is far taller than the answer. */}
        <div className="grid gap-6 py-6 sm:py-8 lg:grid-cols-[2fr_1fr] lg:has-[form]:items-start">
          <AnswerBand kind={summarizeToday(sectors, statuses).kind} onStrike={onStrike} unknown={unknown} />
          <div className="flex flex-col gap-6">
            <ScheduledStrikes scheduled={scheduled} />
            {pushPublicKey && (
              <NotificationSignup publicKey={pushPublicKey} sectors={sectors.map(({ id, name }) => ({ id, name }))} />
            )}
          </div>
        </div>
        <SectorList sectors={ordered} statusOf={statusOf} />
      </main>
    </>
  );
}
