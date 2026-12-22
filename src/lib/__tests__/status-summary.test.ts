import { describe, expect, it } from "vitest";
import { SECTORS } from "@/lib/sectors";
import type { SectorStatus } from "@/types/strike";
import { sectorState, summarizeToday } from "../status-summary";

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

  it("is normal when there is data and no strike", () => {
    expect(sectorState(status("subte", false))).toBe("normal");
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

  it("says there is no strike when every known sector is normal", () => {
    expect(summarizeToday(SECTORS, [status("tren", false)])).toEqual({
      kind: "clear",
      title: "No, hoy no hay paros",
    });
  });

  it("does not claim there is no strike without data", () => {
    expect(summarizeToday(SECTORS, [])).toEqual({
      kind: "unknown",
      title: "Todavía no hay datos de hoy",
    });
  });
});
