import { describe, expect, it } from "vitest";
import { SECTORS, formatAffectedCount, getSector } from "@/lib/sectors";

describe("education sector", () => {
  it("searches for university strikes", () => {
    expect(getSector("education").queries).toContain("paro universitario hoy");
  });

  it("keeps the school queries", () => {
    expect(getSector("education").queries).toEqual(
      expect.arrayContaining([
        "paro docente hoy amba",
        "paro educación hoy buenos aires",
        "paro escuelas hoy amba",
      ]),
    );
  });
});

describe("formatAffectedCount", () => {
  it("uses the singular label for one item", () => {
    expect(formatAffectedCount(1, getSector("education"))).toBe("1 nivel");
    expect(formatAffectedCount(1, getSector("colectivo"))).toBe("1 línea");
  });

  it("keeps the plural label for other counts", () => {
    expect(formatAffectedCount(2, getSector("education"))).toBe("2 niveles");
    expect(formatAffectedCount(3, getSector("colectivo"))).toBe("3 líneas");
  });

  it("has a singular label for every sector", () => {
    for (const sector of SECTORS) {
      expect(formatAffectedCount(1, sector)).not.toBe(`1 ${sector.affectedLabel}`);
    }
  });
});
