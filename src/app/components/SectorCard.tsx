"use client";

import { formatAffectedCount, type SectorConfig } from "@/lib/sectors";
import type { SectorStatus } from "@/types/strike";
import { sectorState, type SectorState } from "@/lib/status-summary";

interface SectorCardProps {
  sector: SectorConfig;
  status: SectorStatus | undefined;
  expanded: boolean;
  onToggle: () => void;
}

const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** `YYYY-MM-DD` → "viernes 18/12". */
export function formatAnnouncedDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return `${WEEKDAYS[weekday]} ${day}/${month}`;
}

const BADGES: Record<SectorState, { label: string; badge: string; dot: string }> = {
  strike: { label: "Paro activo", badge: "text-red-700 bg-red-50 border-red-200", dot: "bg-red-500" },
  normal: { label: "Normal", badge: "text-emerald-700 bg-emerald-50 border-emerald-200", dot: "bg-emerald-500" },
  unknown: { label: "Sin datos", badge: "text-zinc-600 bg-zinc-100 border-zinc-200", dot: "bg-zinc-400" },
};

function StatusBadge({ state }: { state: SectorState }) {
  const { label, badge, dot } = BADGES[state];
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border ${badge}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
      {label}
    </span>
  );
}

export function SectorCard({ sector, status, expanded, onToggle }: SectorCardProps) {
  const isStrike = status?.isStrikeActive ?? false;
  const affectedLines = status?.affectedLines ?? [];
  const hasDetails = isStrike && affectedLines.length > 0;
  const announced = isStrike ? undefined : status?.announced;

  return (
    <article
      className={`p-4 rounded-xl border transition-all duration-200 ${
        isStrike
          ? "bg-red-50/60 border-red-200"
          : "bg-white border-zinc-200 hover:border-zinc-300"
      } ${expanded ? "shadow-md" : "shadow-sm"}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-sm font-semibold text-zinc-900 truncate">{sector.name}</h2>
        </div>
        <StatusBadge state={sectorState(status)} />
      </div>

      <div className="mt-2 flex items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-zinc-600 bg-zinc-100 px-2 py-0.5 rounded-full">
          {sector.scope}
        </span>
        {hasDetails && (
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={expanded}
            aria-controls={`detail-${sector.id}`}
            className="text-xs font-semibold text-zinc-600 hover:text-zinc-900 underline underline-offset-2 transition-colors"
            aria-label={
              expanded
                ? "Ocultar detalle"
                : `Ver detalle (${formatAffectedCount(affectedLines.length, sector)})`
            }
          >
            {expanded ? "Ocultar" : formatAffectedCount(affectedLines.length, sector)}
          </button>
        )}
      </div>

      {isStrike && status?.headline && (
        <p className="mt-2 text-xs text-zinc-700 line-clamp-2">
          <span className="font-semibold">Fuente: </span>
          {status.sourceUrl ? (
            <a
              href={status.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-2 decoration-zinc-300 hover:text-zinc-900"
            >
              {status.headline}
            </a>
          ) : (
            status.headline
          )}
        </p>
      )}

      {announced && (
        <a
          href={announced.url}
          target="_blank"
          rel="noopener noreferrer"
          title={announced.headline}
          className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 px-2 py-0.5 rounded-full transition-colors"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
          Paro anunciado: {formatAnnouncedDate(announced.date)}
        </a>
      )}

      {expanded && hasDetails && (
        <div id={`detail-${sector.id}`} className="mt-3 pt-3 border-t border-red-200">
          <p className="text-xs font-medium text-red-800 mb-2">Detalle:</p>
          <div className="flex flex-wrap gap-1.5">
            {affectedLines.map((line) => (
              <span
                key={line}
                className="text-xs font-semibold uppercase tracking-wide bg-red-50 text-red-700 border border-red-200 px-2 py-0.5 rounded"
              >
                {line}
              </span>
            ))}
          </div>
        </div>
      )}
    </article>
  );
}
