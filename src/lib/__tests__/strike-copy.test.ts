import { describe, expect, it } from "vitest";
import { SECTORS } from "@/lib/sectors";
import type { SectorStatus } from "@/types/strike";
import { affectedText, formatAnnouncedDate, strikeTitle } from "../strike-copy";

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
