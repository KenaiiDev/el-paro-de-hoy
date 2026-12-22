"use client";

import { useState } from "react";
import type { SectorConfig } from "@/lib/sectors";
import type { SectorStatus } from "@/types/strike";
import { SectorCard } from "./SectorCard";
import { LastSync } from "./LastSync";
import { isAnnounced, orderSectors, summarizeToday, type TodaySummary } from "@/lib/status-summary";

type Filter = "all" | "strike" | "announced";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Todos" },
  { id: "strike", label: "Con paro" },
  { id: "announced", label: "Anunciados" },
];

const SUMMARY_STYLES: Record<TodaySummary["kind"], string> = {
  strike: "bg-red-50 border-red-200 text-red-800",
  clear: "bg-emerald-50 border-emerald-200 text-emerald-800",
  unknown: "bg-zinc-100 border-zinc-200 text-zinc-700",
};

interface StrikeDashboardProps {
  sectors: readonly SectorConfig[];
  statuses: SectorStatus[];
  lastUpdate: string | undefined;
}

function TabButton({
  active,
  label,
  count,
  onClick,
}: {
  active: boolean;
  label: string;
  count: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`px-4 py-2 text-sm font-semibold rounded-lg transition-colors ${
        active
          ? "bg-zinc-900 text-white shadow-sm"
          : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
      }`}
    >
      {label} ({count})
    </button>
  );
}

export function StrikeDashboard({ sectors, statuses, lastUpdate }: StrikeDashboardProps) {
  const statusOf = (id: string) => statuses.find((s) => s.id === id);
  const ordered = orderSectors(sectors, statuses);
  const bySector: Record<Filter, SectorConfig[]> = {
    all: ordered,
    strike: ordered.filter((s) => statusOf(s.id)?.isStrikeActive),
    announced: ordered.filter((s) => isAnnounced(statusOf(s.id))),
  };
  const summary = summarizeToday(sectors, statuses);

  const [filter, setFilter] = useState<Filter>("all");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const displayed = bySector[filter];

  const toggleExpanded = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="max-w-4xl mx-auto px-5">
      <header className="pt-8 pb-4">
        <h1 className="mb-2 text-2xl md:text-3xl font-serif font-bold tracking-tight text-zinc-900">
          ¿Hay paro hoy?
        </h1>
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
          <p className="text-sm font-medium text-zinc-600">
            Buenos Aires · Argentina
          </p>
          <span className="hidden sm:inline text-zinc-300" aria-hidden="true">·</span>
          <LastSync timestamp={lastUpdate} />
        </div>
        <div className={`mt-4 rounded-xl border px-4 py-3 ${SUMMARY_STYLES[summary.kind]}`}>
          <p className="text-lg md:text-xl font-bold">{summary.title}</p>
          {summary.note && <p className="mt-1 text-sm font-medium">{summary.note}</p>}
        </div>
      </header>

      <div className="pb-4">
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {FILTERS.map(({ id, label }) => (
            <TabButton
              key={id}
              active={filter === id}
              label={label}
              count={bySector[id].length}
              onClick={() => setFilter(id)}
            />
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-10">
        {displayed.map((sector) => (
          <SectorCard
            key={sector.id}
            sector={sector}
            status={statusOf(sector.id)}
            expanded={expanded.has(sector.id)}
            onToggle={() => toggleExpanded(sector.id)}
          />
        ))}
      </div>
    </div>
  );
}
