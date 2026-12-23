import type { SectorConfig } from "@/lib/sectors";
import type { GeneralStrike, SectorStatus } from "@/types/strike";
import type { TodaySummary } from "@/lib/status-summary";
import { affectedText, endText, hoursText, scheduleText, strikeTitle } from "@/lib/strike-copy";
import { Halftone } from "./Halftone";

interface AnswerBandProps {
  summary: TodaySummary;
  /** Today's general strike, if there is one. */
  general?: GeneralStrike;
  /** Sectors still on strike or, once every strike is over, the ones that had one. In display order. */
  onStrike: { sector: SectorConfig; status: SectorStatus }[];
}

const BAND_COLORS: Record<TodaySummary["kind"], string> = {
  strike: "bg-strike-band",
  over: "bg-unknown",
  clear: "bg-calm",
  unknown: "bg-unknown",
};

const HEADLINE = "font-bold uppercase leading-[0.95] tracking-tight";

function Source({ headline, url }: { headline?: string; url?: string }) {
  if (!headline) return null;
  return (
    <p className="mt-2 text-base">
      Fuente:{" "}
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
          {headline}
        </a>
      ) : (
        <span className="italic">{headline}</span>
      )}
    </p>
  );
}

/** The answer to "¿Hay paro?": its color reads at a glance, its text says it in words. */
export function AnswerBand({ summary: { kind, title, caveat }, general, onStrike }: AnswerBandProps) {
  const strikeCount = onStrike.length + (general ? 1 : 0);
  const size = strikeCount > 1 ? "text-[clamp(2.3rem,7vw,3.75rem)]" : "text-[clamp(2.85rem,9vw,5.25rem)]";

  return (
    <section className={`band-screen px-5 py-6 text-paper-ink sm:px-8 sm:py-8 ${BAND_COLORS[kind]}`}>
      {/* The title of a general strike already says "hoy". */}
      {!general && (
        <p className="text-base font-bold uppercase tracking-wide">{kind === "strike" ? "Hoy: sí." : "Hoy"}</p>
      )}

      {kind === "strike" ? (
        <div className="mt-3 divide-y divide-paper-ink/30">
          {general && (
            <div className="py-4 first:pt-0 last:pb-0">
              <h1 className={`${HEADLINE} ${size}`}>
                <Halftone>{title}</Halftone>
              </h1>
              {general.hours && <p className="mt-2 text-xl font-bold sm:text-2xl">{hoursText(general.hours)}</p>}
              {caveat && <p className="mt-2 text-xl font-bold sm:text-2xl">{caveat}</p>}
              <Source headline={general.headline} url={general.sourceUrl} />
            </div>
          )}
          {onStrike.map(({ sector, status }) => {
            // The schedule already names the lines.
            const affected = (status.hours && scheduleText(status.hours)) ?? affectedText(sector, status);
            return (
              <div key={sector.id} className="py-4 first:pt-0 last:pb-0">
                <h1 className={`${HEADLINE} ${size}`}>
                  <Halftone>{strikeTitle(sector.id)}</Halftone>
                </h1>
                {status.hours && <p className="mt-2 text-xl font-bold sm:text-2xl">{hoursText(status.hours)}</p>}
                {affected && <p className="mt-2 text-xl font-bold sm:text-2xl">{affected}</p>}
                <Source headline={status.headline} url={status.sourceUrl} />
              </div>
            );
          })}
        </div>
      ) : (
        <>
          <h1 className={`mt-2 ${HEADLINE} text-[clamp(2.3rem,7vw,3.75rem)]`}>
            <Halftone>{title}</Halftone>
          </h1>
          {caveat && <p className="mt-3 text-xl">{caveat}</p>}
          {kind === "over" && (
            <ul className="mt-4 divide-y divide-paper-ink/30">
              {onStrike.map(({ sector, status }) => (
                <li key={sector.id} className="py-3 last:pb-0">
                  <p className="text-xl font-bold">
                    {strikeTitle(sector.id)}
                    {status.hours && `: terminó ${endText(status.hours)}`}
                  </p>
                  <Source headline={status.headline} url={status.sourceUrl} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
