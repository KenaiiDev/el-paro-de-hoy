import { describe, expect, it } from "vitest";
import { classifyHeadline } from "@/lib/scraper/classifier";
import { getSector } from "@/lib/sectors";

const classify = (title: string, sector: Parameters<typeof getSector>[0]) =>
  classifyHeadline(title, getSector(sector), new Date("2026-12-23T12:00:00Z"));

describe("lifted strikes", () => {
  it.each([
    ["Levantaron el paro de colectivos en Rosario", "colectivo"],
    ["Levantaron el paro docente en Mendoza", "education"],
    ["La Bancaria levantó el paro en Mendoza", "banking"],
  ] as const)("ignores a strike lifted in another jurisdiction: %s", (title, sector) => {
    expect(classify(title, sector).verdict).toBe("irrelevant");
  });

  it.each([
    ["Metrodelegados levantaron el paro de subte", "subte"],
    ["Conciliación obligatoria: se levantó el paro de trenes previsto para hoy", "tren"],
    ["No habrá paro de subte este jueves", "subte"],
    ["La Bancaria suspendió el paro nacional", "banking"],
  ] as const)("is sure when the sector's own sentence says so: %s", (title, sector) => {
    expect(classify(title, sector)).toMatchObject({ verdict: "lifted", confirmsLift: true });
  });

  it.each([
    ["Se levantó el paro de transporte", "subte"],
    ["Dictaron la conciliación obligatoria en el paro de subte", "subte"],
    ["Paro de subte: el Gobierno evalúa dictar la conciliación obligatoria", "subte"],
    ["¿Se levantó el paro de subte?", "subte"],
  ] as const)("is not sure enough to tell subscribers: %s", (title, sector) => {
    expect(classify(title, sector).confirmsLift).toBeUndefined();
  });

  it.each([
    "Levantaron el paro de trenes, pero sigue el paro de subte",
    "Metrodelegados rechazan la conciliación obligatoria y sigue el paro de subte",
    "Metrodelegados no levantan el paro de subte",
  ])("does not read a strike that goes on as lifted: %s", (title) => {
    expect(classify(title, "subte").verdict).not.toBe("lifted");
  });
});
