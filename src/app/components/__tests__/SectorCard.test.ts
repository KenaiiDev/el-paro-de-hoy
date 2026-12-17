import { describe, expect, it } from "vitest";
import { formatAnnouncedDate } from "../SectorCard";

describe("formatAnnouncedDate", () => {
  it.each([
    ["2026-12-18", "viernes 18/12"],
    ["2026-12-21", "lunes 21/12"],
    ["2027-01-06", "miércoles 6/1"],
  ])("%s → %s", (iso, expected) => {
    expect(formatAnnouncedDate(iso)).toBe(expected);
  });
});
