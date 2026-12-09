import { describe, expect, it } from "vitest";
import { getSector } from "@/lib/sectors";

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
