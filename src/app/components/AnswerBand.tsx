import type { SectorConfig } from "@/lib/sectors";
import type { SectorStatus } from "@/types/strike";
import type { TodaySummary } from "@/lib/status-summary";
import { affectedText, strikeTitle } from "@/lib/strike-copy";
import { Halftone } from "./Halftone";

interface AnswerBandProps {
  kind: TodaySummary["kind"];
  /** Sectors on strike today, in display order. */
  onStrike: { sector: SectorConfig; status: SectorStatus }[];
  /** Sectors with no status for today. */
  unknown: readonly SectorConfig[];
}

const BAND_COLORS: Record<TodaySummary["kind"], string> = {
  strike: "bg-strike-band",
  clear: "bg-calm",
  unknown: "bg-unknown",
};

const HEADLINE = "font-bold uppercase leading-[0.95] tracking-tight";

/** The answer to "¿Hay paro?": its color reads at a glance, its text says it in words. */
export function AnswerBand({ kind, onStrike, unknown }: AnswerBandProps) {
  return (
    <section className={`band-screen px-5 py-6 text-paper-ink sm:px-8 sm:py-8 ${BAND_COLORS[kind]}`}>
      <p className="text-base font-bold uppercase tracking-wide">
        {kind === "strike" ? "Hoy: sí." : kind === "clear" ? "Hoy: no." : "Hoy"}
      </p>

      {kind === "strike" ? (
        <div className="mt-3 divide-y divide-paper-ink/30">
          {onStrike.map(({ sector, status }) => {
            const affected = affectedText(sector, status);
            const size = onStrike.length > 1 ? "text-[clamp(2.3rem,7vw,3.75rem)]" : "text-[clamp(2.85rem,9vw,5.25rem)]";
            return (
              <div key={sector.id} className="py-4 first:pt-0 last:pb-0">
                <h1 className={`${HEADLINE} ${size}`}>
                  <Halftone>{strikeTitle(sector.id)}</Halftone>
                </h1>
                {affected && <p className="mt-2 text-xl font-bold sm:text-2xl">{affected}</p>}
                {status.headline && (
                  <p className="mt-2 text-base">
                    Fuente:{" "}
                    {status.sourceUrl ? (
                      <a href={status.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                        {status.headline}
                      </a>
                    ) : (
                      <span className="italic">{status.headline}</span>
                    )}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <>
          <h1 className={`mt-2 ${HEADLINE} text-[clamp(2.85rem,9vw,5.25rem)]`}>
            <Halftone>{kind === "clear" ? "Hoy no hay paros" : "Todavía no hay datos de hoy"}</Halftone>
          </h1>
          {kind === "clear" && (
            <p className="mt-3 text-xl">
              {unknown.length > 0
                ? `Los demás servicios funcionan con normalidad. Sin datos de: ${unknown.map((s) => s.name).join(", ")}.`
                : "Todos los servicios funcionan con normalidad."}
            </p>
          )}
        </>
      )}
    </section>
  );
}
