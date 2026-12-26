import type { ReactNode } from "react";
import type { SpecialDate, SpecialDateMotif } from "@/lib/special-dates";

const SKY = "#8fb0c4";
const WHITE = "#fbfaf6";
const SUN = "#b8923f";
const INK = "#2e2b27";

/** A row of diamonds, like the ornamental rules old printers kept in their type cases. */
function Rule({ colors }: { colors: readonly [string, string] }) {
  return (
    <svg viewBox="0 0 60 12" className="h-3 w-15">
      {[6, 18, 30, 42, 54].map((x, i) => (
        <path key={x} d={`M${x} 1l5 5-5 5-5-5z`} fill={colors[i % 2]} />
      ))}
    </svg>
  );
}

const MOTIFS: Record<SpecialDateMotif, ReactNode> = {
  festive: <Rule colors={["#4f5b3e", "#8e3329"]} />,
  gold: <Rule colors={[SUN, "#d3b978"]} />,
  ink: <Rule colors={[INK, "#6b6760"]} />,
  scarf: (
    <svg viewBox="0 0 28 26" className="h-6.5 w-7" fill={WHITE} stroke={INK} strokeWidth="1.1" strokeLinejoin="round">
      <path d="M13 18L4 21l3 1 0 3 8-5zM15 18l9 3-3 1 0 3-8-5z" />
      <path d="M14 1C7 1 3 6 3 11c0 4 5 7 9 8h4c4-1 9-4 9-8 0-5-4-10-11-10z" />
      <path d="M14 7c-4 0-6 2-6 4 0 3 3 5 6 6 3-1 6-3 6-6 0-2-2-4-6-4z" fill="#b9b4a8" />
      <circle cx="14" cy="19" r="1.9" />
    </svg>
  ),
  ribbon: (
    <svg viewBox="0 0 20 24" className="h-6 w-5" fill="none">
      {[
        { stroke: INK, strokeWidth: 6.4 },
        { stroke: SKY, strokeWidth: 5.2 },
        { stroke: WHITE, strokeWidth: 1.8 },
      ].map((line) => (
        <path key={line.stroke} d="M4 22L13 9c2-3 0-5-3-5S5 6 7 9l9 13" {...line} />
      ))}
    </svg>
  ),
  cockade: (
    <svg viewBox="0 0 24 24" className="size-6">
      <circle cx="12" cy="12" r="11" fill={SKY} stroke={INK} strokeWidth="0.8" />
      <circle cx="12" cy="12" r="7.3" fill={WHITE} />
      <circle cx="12" cy="12" r="3.7" fill={SKY} />
    </svg>
  ),
  flag: (
    <svg viewBox="0 0 32 20" className="h-5 w-8">
      <path d="M0 0h32v20H0z" fill={SKY} />
      <path d="M0 6.7h32v6.6H0z" fill={WHITE} />
      <circle cx="16" cy="10" r="2.2" fill={SUN} />
      <path d="M0.4 0.4h31.2v19.2H0.4z" fill="none" stroke={INK} strokeWidth="0.8" />
    </svg>
  ),
};

/** One quiet line under the masthead. It never touches the answer, whose colors already mean something. */
export function SpecialDateNote({ specialDate }: { specialDate: SpecialDate }) {
  return (
    <div className="border-b border-ink/30">
      <p className="mx-auto flex max-w-5xl items-center justify-center gap-3 px-4 py-2 text-center italic sm:px-6">
        <span aria-hidden="true" className="shrink-0">
          {MOTIFS[specialDate.motif]}
        </span>
        {specialDate.message}
      </p>
    </div>
  );
}
