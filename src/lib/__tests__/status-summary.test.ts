import { describe, expect, it } from "vitest";
import { SECTORS } from "@/lib/sectors";
import type { GeneralStrike, SectorStatus } from "@/types/strike";
import { isAnnounced, orderSectors, sectorState, summarizeToday } from "../status-summary";

function status(id: SectorStatus["id"], isStrikeActive: boolean): SectorStatus {
  return { id, isStrikeActive, affectedLines: [], lastUpdate: "2026-12-22T12:00:00.000Z" };
}

describe("sectorState", () => {
  it("is unknown when the sector has no status", () => {
    expect(sectorState(undefined)).toBe("unknown");
  });

  it("is strike when the strike is active", () => {
    expect(sectorState(status("subte", true))).toBe("strike");
  });

  it("is clear when there is data and no strike", () => {
    expect(sectorState(status("subte", false))).toBe("clear");
  });
});

describe("summarizeToday", () => {
  it("names the sectors on strike, in sector order", () => {
    const statuses = [status("banking", true), status("subte", true), status("tren", false)];
    expect(summarizeToday(SECTORS, statuses)).toEqual({
      kind: "strike",
      title: "Sí, hay paro en Subtes y Bancarios",
    });
  });

  it("names a single sector on strike", () => {
    expect(summarizeToday(SECTORS, [status("tren", true)])).toEqual({
      kind: "strike",
      title: "Sí, hay paro en Trenes",
    });
  });

  it("says no strike was found, without claiming that there is none", () => {
    const statuses = SECTORS.map((s) => status(s.id, false));
    expect(summarizeToday(SECTORS, statuses)).toEqual({
      kind: "clear",
      title: "No encontramos paros hoy",
      caveat: "Puede haber paros que no detectamos.",
    });
  });

  it("names the sectors without data next to the caveat", () => {
    const statuses = SECTORS.filter((s) => s.id !== "subte" && s.id !== "banking").map((s) => status(s.id, false));
    expect(summarizeToday(SECTORS, statuses).caveat).toBe(
      "Puede haber paros que no detectamos. Sin datos de: Subtes y Bancarios."
    );
  });

  it("does not claim there is no strike without data", () => {
    expect(summarizeToday(SECTORS, [])).toEqual({
      kind: "unknown",
      title: "Todavía no hay datos de hoy",
    });
  });
});

function announcedFor(id: SectorStatus["id"], date: string, isStrikeActive = false): SectorStatus {
  return {
    ...status(id, isStrikeActive),
    announced: { date, headline: "Anuncian paro", url: "https://example.com/nota" },
  };
}

describe("isAnnounced", () => {
  it("is true for an announcement on a sector without a strike today", () => {
    expect(isAnnounced(announcedFor("tren", "2026-12-23"))).toBe(true);
  });

  it("is false when the sector is already on strike today", () => {
    expect(isAnnounced(announcedFor("tren", "2026-12-23", true))).toBe(false);
  });

  it("is false without data or without an announcement", () => {
    expect(isAnnounced(undefined)).toBe(false);
    expect(isAnnounced(status("tren", false))).toBe(false);
  });
});

describe("summarizeToday with announcements", () => {
  it("adds a note counting the announced strikes", () => {
    const statuses = [announcedFor("tren", "2026-12-23"), status("subte", false)];
    expect(summarizeToday(SECTORS, statuses)).toMatchObject({
      kind: "clear",
      note: "1 paro anunciado para los próximos días",
    });
  });

  it("uses the plural for several announcements", () => {
    const statuses = [announcedFor("tren", "2026-12-23"), announcedFor("banking", "2026-12-24")];
    expect(summarizeToday(SECTORS, statuses).note).toBe("2 paros anunciados para los próximos días");
  });
});

describe("summarizeToday with a general strike", () => {
  const general = (overrides: Partial<GeneralStrike> = {}): GeneralStrike => ({
    id: "general",
    isStrikeActive: true,
    lastUpdate: "2026-12-21T13:00:00.000Z",
    ...overrides,
  });

  it("names only the sectors confirmed on their own", () => {
    const statuses = [status("subte", true), status("tren", false), status("colectivo", false)];
    expect(summarizeToday(SECTORS, statuses, general())).toEqual({
      kind: "strike",
      title: "Hoy hay paro general",
      caveat: "Sectores confirmados: Subtes.",
    });
  });

  it("says so when no sector is confirmed yet", () => {
    expect(summarizeToday(SECTORS, [status("tren", false)], general())).toEqual({
      kind: "strike",
      title: "Hoy hay paro general",
      caveat: "Todavía no confirmamos qué servicios afecta.",
    });
  });

  it("counts one announced for a later day without calling it today's", () => {
    const announced = { date: "2026-12-29", headline: "Paro general", url: "https://example.com" };
    expect(summarizeToday(SECTORS, [status("tren", false)], general({ isStrikeActive: false, announced }))).toMatchObject({
      kind: "clear",
      note: "1 paro anunciado para los próximos días",
    });
  });
});

describe("orderSectors", () => {
  it("puts strikes first, then announcements, then the rest, keeping sector order in each group", () => {
    const statuses = [
      status("colectivo", false),
      announcedFor("tren", "2026-12-23"),
      status("banking", true),
      status("subte", true),
    ];
    const ids = orderSectors(SECTORS, statuses).map((s) => s.id);
    expect(ids.slice(0, 3)).toEqual(["subte", "banking", "tren"]);
    expect(ids).toHaveLength(SECTORS.length);
    expect(ids.slice(3)).toEqual(
      SECTORS.map((s) => s.id).filter((id) => !["subte", "banking", "tren"].includes(id))
    );
  });
});
