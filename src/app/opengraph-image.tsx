import { ImageResponse } from "next/og";
import { SECTORS } from "@/lib/sectors";
import { summarizeToday, type TodaySummary } from "@/lib/status-summary";
import { SectorService } from "@/services/sector.service";

export const revalidate = 60;
export const alt = "¿Hay paro hoy? Estado de los paros en Buenos Aires";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const COLORS: Record<TodaySummary["kind"], { background: string; accent: string }> = {
  strike: { background: "#fef2f2", accent: "#b91c1c" },
  clear: { background: "#ecfdf5", accent: "#047857" },
  unknown: { background: "#f4f4f5", accent: "#3f3f46" },
};

/** Shared previews say whether there is a strike today, not just the site name. */
export default async function OpenGraphImage() {
  const statuses = await SectorService.getFreshStatuses();
  const summary = summarizeToday(SECTORS, statuses);
  const { background, accent } = COLORS[summary.kind];

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "80px",
          background,
          color: "#18181b",
        }}
      >
        <div style={{ fontSize: 40, fontWeight: 600, color: "#52525b" }}>¿Hay paro hoy?</div>
        <div style={{ marginTop: 24, fontSize: 72, fontWeight: 700, color: accent, lineHeight: 1.1 }}>
          {summary.title}
        </div>
        {summary.note && <div style={{ marginTop: 24, fontSize: 36 }}>{summary.note}</div>}
        <div style={{ marginTop: "auto", fontSize: 28, color: "#52525b" }}>Buenos Aires · Argentina</div>
      </div>
    ),
    size
  );
}
