import type { GeneralStrike } from "@/types/strike";
import type { TodaySummary } from "@/lib/status-summary";
import { hoursText } from "@/lib/strike-copy";
import { Halftone } from "./Halftone";
import { Source } from "./Source";

interface AnswerBandProps {
  summary: TodaySummary;
  /** Today's general strike, while it is on. Its details go here because it has no row in the sector list. */
  general?: GeneralStrike;
}

const BAND_COLORS: Record<TodaySummary["kind"], string> = {
  strike: "bg-strike-band",
  over: "bg-unknown",
  clear: "bg-calm",
  unknown: "bg-unknown",
};

/** The answer to "¿Hay paro?" in one sentence: its color reads at a glance. The details are in each sector. */
export function AnswerBand({ summary: { kind, title, caveat }, general }: AnswerBandProps) {
  return (
    <section className={`band-screen px-5 py-6 text-paper-ink sm:px-8 sm:py-8 ${BAND_COLORS[kind]}`}>
      {/* The title of a general strike already says "hoy". */}
      {!general && <p className="mb-2 text-base font-bold uppercase tracking-wide">Hoy</p>}
      <h1 className="text-[clamp(2.3rem,7vw,3.75rem)] font-bold uppercase leading-[0.95] tracking-tight">
        <Halftone>{title}</Halftone>
      </h1>
      {general?.hours && <p className="mt-3 text-xl font-bold sm:text-2xl">{hoursText(general.hours)}</p>}
      {caveat && <p className="mt-3 text-xl">{caveat}</p>}
      <Source headline={general?.headline} url={general?.sourceUrl} className="mt-2 text-base" />
    </section>
  );
}
