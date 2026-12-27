import { describe, expect, it } from "vitest";
import { SECTORS } from "@/lib/sectors";
import type { SectorStatus } from "@/types/strike";
import { affectedText, formatAnnouncedDate, strikeTitle, hoursText, scheduleText, formatUpcomingDate } from "../strike-copy";

const sector = (id: SectorStatus["id"]) => SECTORS.find((s) => s.id === id)!;

function strike(id: SectorStatus["id"], affectedLines: string[]): SectorStatus {
  return { id, isStrikeActive: true, affectedLines, lastUpdate: "2026-12-22T12:00:00.000Z" };
}

describe("formatAnnouncedDate", () => {
  it.each([
    ["2026-12-18", "viernes 18/12"],
    ["2026-12-21", "lunes 21/12"],
    ["2027-01-06", "miércoles 6/1"],
  ])("%s → %s", (iso, expected) => {
    expect(formatAnnouncedDate(iso)).toBe(expected);
  });
});

describe("strikeTitle", () => {
  it.each([
    ["subte", "Paro de subtes"],
    ["tren", "Paro de trenes"],
    ["banking", "Paro bancario"],
    ["justice", "Paro judicial"],
  ] as const)("%s → %s", (id, expected) => {
    expect(strikeTitle(id)).toBe(expected);
  });

  it("has a title for every sector", () => {
    for (const s of SECTORS) expect(strikeTitle(s.id)).toMatch(/^Paro /);
  });
});

describe("affectedText", () => {
  it("lists the affected items with the sector's plural label", () => {
    expect(affectedText(sector("subte"), strike("subte", ["A", "B", "D"]))).toBe("Líneas: A, B y D");
  });

  it("uses the singular label for a single item", () => {
    expect(affectedText(sector("tren"), strike("tren", ["Roca"]))).toBe("Línea: Roca");
  });

  it("is undefined when no affected items were found", () => {
    expect(affectedText(sector("banking"), strike("banking", []))).toBeUndefined();
  });
});

describe("strike hours", () => {
  const h = (hours: number) => hours * 60;

  it("says when the strike is", () => {
    expect(hoursText({ from: h(13), to: h(17) })).toBe("De 13 a 17");
    expect(hoursText({ from: 630, to: h(12) })).toBe("De 10:30 a 12");
    expect(hoursText({ from: h(11), to: h(15), staggered: true })).toBe("De 11 a 15, escalonado");
    expect(hoursText({ from: 0, to: h(24) })).toBe("Todo el día");
  });

  it("groups the lines by turn, in order", () => {
    const lines = [
      { line: "Subte A", from: h(14), to: h(15) },
      { line: "Subte D", from: h(11), to: h(12) },
      { line: "Subte E", from: h(13), to: h(14) },
      { line: "Subte H", from: h(11), to: h(12) },
      { line: "Premetro", from: h(13), to: h(14) },
    ];
    expect(scheduleText({ from: h(11), to: h(15), staggered: true, lines })).toBe(
      // No-break spaces: a turn never splits across two lines of the page.
      "D y H: 11 a 12 · E y Premetro: 13 a 14 · A: 14 a 15".replace(/(?<!·) (?!·)/g, "\u00a0")
    );
    expect(scheduleText({ from: h(11), to: h(15), lines })).toBeUndefined();
  });
});

describe("formatUpcomingDate", () => {
  // 23:30 in Buenos Aires on the 22nd, already the 23rd in UTC.
  const now = new Date("2026-12-23T02:30:00.000Z");

  it("says when the strike is tomorrow in Buenos Aires", () => {
    expect(formatUpcomingDate("2026-12-23", now)).toBe("mañana miércoles 23/12");
  });

  it("gives only the date for later days", () => {
    expect(formatUpcomingDate("2026-12-24", now)).toBe("jueves 24/12");
  });

  it("recognizes tomorrow across the end of the year", () => {
    expect(formatUpcomingDate("2027-01-01", new Date("2026-12-31T15:00:00.000Z"))).toBe("mañana viernes 1/1");
  });
});
