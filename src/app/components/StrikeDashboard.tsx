import type { SectorConfig } from "@/lib/sectors";
import type { GeneralStrike, SectorStatus } from "@/types/strike";
import { isAnnounced, orderSectors, sectorState, summarizeToday } from "@/lib/status-summary";
import { isStrikeOver } from "@/lib/strike-day";
import { strikeTitle } from "@/lib/strike-copy";
import { AnswerBand } from "./AnswerBand";
import { LastSync } from "./LastSync";
import { NotificationSignup } from "./NotificationSignup";
import { ScheduledStrikes } from "./ScheduledStrikes";
import { SectorList } from "./SectorList";

interface StrikeDashboardProps {
  sectors: readonly SectorConfig[];
  statuses: SectorStatus[];
  general?: GeneralStrike;
  /** When the page is made: it decides which strikes are already over. */
  now: Date;
  lastUpdate: string | undefined;
  /** Today in Buenos Aires, e.g. "martes, 22 de diciembre de 2026". */
  dateline: string;
  /** Null when push notifications are not configured. */
  pushPublicKey: string | null;
}

export function StrikeDashboard({ sectors, statuses, general, now, lastUpdate, dateline, pushPublicKey }: StrikeDashboardProps) {
  const byId = new Map(statuses.map((s) => [s.id, s]));
  const statusOf = (id: SectorConfig["id"]) => byId.get(id);
  const ordered = orderSectors(sectors, statuses, now);
  const summary = summarizeToday(sectors, statuses, general, now);

  const onStrike = ordered.flatMap((sector) => {
    const status = statusOf(sector.id);
    return status && sectorState(status, now) === (summary.kind === "over" ? "over" : "strike") ? [{ sector, status }] : [];
  });
  const scheduledSectors = ordered.flatMap((sector) => {
    const status = statusOf(sector.id);
    return isAnnounced(status) && status?.announced ? [{ id: sector.id, name: sector.name, announced: status.announced }] : [];
  });
  const scheduled = [
    ...(isAnnounced(general) && general?.announced
      ? [{ id: general.id, name: strikeTitle(general.id), announced: general.announced }]
      : []),
    ...scheduledSectors,
  ];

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
          <AnswerBand
            summary={summary}
            general={general?.isStrikeActive && !isStrikeOver(general, now) ? general : undefined}
            onStrike={onStrike}
          />
          <div className="flex flex-col gap-6">
            <ScheduledStrikes scheduled={scheduled} />
            {pushPublicKey && (
              <NotificationSignup publicKey={pushPublicKey} sectors={sectors.map(({ id, name }) => ({ id, name }))} />
            )}
          </div>
        </div>
        <SectorList sectors={ordered} statusOf={statusOf} now={now} />
      </main>
    </>
  );
}
