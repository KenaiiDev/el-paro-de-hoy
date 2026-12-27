import { describe, expect, it } from "vitest";
import { SECTORS } from "@/lib/sectors";
import type { GeneralStrike, SectorStatus } from "@/types/strike";
import { isAnnounced, orderSectors, scheduledStrikes, sectorState, summarizeToday } from "../status-summary";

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

describe("when a strike is over", () => {
  const NOW = new Date("2026-12-21T19:00:00Z"); // 16:00 in Buenos Aires
  const until = (id: SectorStatus["id"], to: number): SectorStatus => ({
    ...status(id, true),
    hours: { from: 600, to: to * 60, outlets: 2 },
  });
  const general = (to: number): GeneralStrike => ({
    id: "general", isStrikeActive: true, lastUpdate: "2026-12-21T18:00:00Z", hours: { from: 600, to: to * 60, outlets: 2 },
  });

  it("says that it is over, and on whose word", () => {
    expect(sectorState(until("subte", 15), NOW)).toBe("over");
    expect(summarizeToday(SECTORS, [until("subte", 15), status("tren", false)], undefined, NOW)).toEqual({
      kind: "over",
      title: "Terminó el paro en Subtes",
      caveat: "Según el horario anunciado. Puede haber demoras.",
    });
  });

  it("names only the sectors still on strike while there are any", () => {
    expect(summarizeToday(SECTORS, [until("subte", 15), until("banking", 17)], undefined, NOW)).toEqual({
      kind: "strike",
      title: "Sí, hay paro en Bancarios",
    });
  });

  it("ends the general strike apart from the sectors", () => {
    expect(summarizeToday(SECTORS, [until("banking", 17)], general(14), NOW).title).toBe("Sí, hay paro en Bancarios");
    expect(summarizeToday(SECTORS, [until("subte", 15)], general(14), NOW).title).toBe("Terminó el paro general");
    expect(summarizeToday(SECTORS, [until("subte", 15)], general(17), NOW)).toMatchObject({
      kind: "strike",
      title: "Hoy hay paro general",
      caveat: "Sectores confirmados: Subtes.",
    });
  });

  it("lists the finished strikes after the ones still on", () => {
    const ids = orderSectors(SECTORS, [until("subte", 15), until("banking", 17)], NOW).map((s) => s.id);
    expect(ids.slice(0, 2)).toEqual(["banking", "subte"]);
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

describe("scheduledStrikes", () => {
  const announced = { date: "2026-12-23", headline: "Anuncian paro", url: "https://example.com/nota" };

  it("lists the announced strikes in the order of the sectors, without the rest", () => {
    const statuses = [announcedFor("banking", "2026-12-23"), status("tren", false), announcedFor("subte", "2026-12-23")];
    expect(scheduledStrikes(SECTORS, statuses)).toEqual([
      { id: "subte", name: "Subtes", announced },
      { id: "banking", name: "Bancarios", announced },
    ]);
  });

  it("includes a sector that is also on strike today", () => {
    expect(scheduledStrikes(SECTORS, [announcedFor("tren", "2026-12-23", true)])).toEqual([
      { id: "tren", name: "Trenes", announced },
    ]);
  });

  it.each([true, false])("puts a general strike first (on strike today: %s)", (isStrikeActive) => {
    const general: GeneralStrike = { id: "general", isStrikeActive, lastUpdate: "2026-12-22T12:00:00.000Z", announced };
    expect(scheduledStrikes(SECTORS, [announcedFor("tren", "2026-12-23")], general)).toEqual([
      { id: "general", name: "Paro general", announced },
      { id: "tren", name: "Trenes", announced },
    ]);
  });
});
