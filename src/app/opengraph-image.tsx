import { ImageResponse } from "next/og";
import { SECTORS } from "@/lib/sectors";
import { summarizeToday, type TodaySummary } from "@/lib/status-summary";
import { GeneralStrikeService } from "@/services/general-strike.service";
import { SectorService } from "@/services/sector.service";

export const revalidate = 60;
export const alt = "¿Hay paro? Estado de los paros de hoy en Buenos Aires";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Same ink-saving palette as the page: the band color is the answer.
const BAND: Record<TodaySummary["kind"], string> = {
  strike: "#9b3d33",
  over: "#6b6760",
  clear: "#4f5b3e",
  unknown: "#6b6760",
};

/** Shared previews say whether there is a strike today, not just the site name. */
export default async function OpenGraphImage() {
  const [statuses, general] = await Promise.all([SectorService.getFreshStatuses(), GeneralStrikeService.getFresh()]);
  const summary = summarizeToday(SECTORS, statuses, general);
  const band = BAND[summary.kind];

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
          background: band,
          color: "#f3f1ea",
        }}
      >
        <div style={{ fontSize: 44 }}>¿Hay paro?</div>
        <div style={{ marginTop: 24, fontSize: 76, fontWeight: 700, lineHeight: 1.05, textTransform: "uppercase" }}>
          {summary.title}
        </div>
        {summary.caveat && <div style={{ marginTop: 24, fontSize: 32 }}>{summary.caveat}</div>}
        {summary.note && <div style={{ marginTop: 24, fontSize: 36 }}>{summary.note}</div>}
        <div style={{ marginTop: "auto", fontSize: 28 }}>Buenos Aires · Argentina</div>
      </div>
    ),
    size
  );
}
