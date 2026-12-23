import { describe, expect, it } from "vitest";
import { classifyHeadline } from "@/lib/scraper/classifier";
import { getSector } from "@/lib/sectors";

const classify = (title: string, sector: Parameters<typeof getSector>[0]) =>
  classifyHeadline(title, getSector(sector), new Date("2026-12-23T12:00:00Z"));

describe("lifted strikes", () => {
  it.each([
    ["Levantaron el paro de colectivos en Rosario", "colectivo"],
    ["Levantaron el paro docente en Mendoza", "education"],
  ] as const)("ignores a strike lifted in another jurisdiction: %s", (title, sector) => {
    expect(classify(title, sector).verdict).toBe("irrelevant");
  });

  it("says whether the lifted strike names the sector", () => {
    expect(classify("Metrodelegados levantaron el paro de subte", "subte")).toMatchObject({
      verdict: "lifted",
      strength: "strong",
    });
    expect(classify("Se levantó el paro de transporte", "subte")).toMatchObject({ verdict: "lifted", strength: "weak" });
  });

  it("still reads a lifted strike of a national sector that names a province", () => {
    expect(classify("La Bancaria levantó el paro en Mendoza", "banking").verdict).toBe("lifted");
  });
});
