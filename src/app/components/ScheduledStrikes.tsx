import type { ScheduledStrike } from "@/lib/status-summary";
import { formatUpcomingDate } from "@/lib/strike-copy";

interface ScheduledStrikesProps {
  scheduled: ScheduledStrike[];
  /** When the page is made: it decides which day is tomorrow. */
  now: Date;
}

/** Strikes announced for the coming days, kept apart from today's answer. */
export function ScheduledStrikes({ scheduled, now }: ScheduledStrikesProps) {
  return (
    <aside className="border-2 border-ink p-4" aria-labelledby="scheduled-title">
      <h2 id="scheduled-title" className="border-b border-ink pb-2 text-lg font-bold uppercase tracking-wide">
        Paros programados
      </h2>
      {scheduled.length === 0 ? (
        <p className="pt-3 text-base">No encontramos paros anunciados para mañana ni los próximos días.</p>
      ) : (
        <ul className="divide-y divide-ink/20">
          {scheduled.map(({ id, name, announced }) => (
            <li key={id} className="py-3">
              <p className="text-lg font-bold">{name}</p>
              <p className="text-base">
                <span className="inline-block first-letter:uppercase">{formatUpcomingDate(announced.date, now)}</span> ·{" "}
                <a href={announced.url} target="_blank" rel="noopener noreferrer" title={announced.headline} className="underline underline-offset-2">
                  Ver nota
                </a>
              </p>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
