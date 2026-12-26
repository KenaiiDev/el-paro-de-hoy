import { describe, expect, it } from "vitest";
import { specialDateFor } from "@/lib/special-dates";

/** Noon in Buenos Aires on the given day. */
const noon = (day: string) => new Date(`${day}T15:00:00Z`);

describe("specialDateFor", () => {
  it.each([
    ["2026-12-25", "Feliz Navidad.", "festive"],
    ["2027-01-01", "Feliz Año Nuevo.", "gold"],
    ["2027-03-24", "Memoria, Verdad y Justicia.", "scarf"],
    ["2027-04-02", "A los caídos y veteranos de Malvinas.", "ribbon"],
    ["2027-05-01", "Feliz Día de los Trabajadores.", "ink"],
    ["2027-05-25", "Feliz 25 de Mayo.", "cockade"],
    ["2027-06-20", "Feliz Día de la Bandera.", "flag"],
    ["2027-07-09", "Feliz Día de la Independencia.", "cockade"],
  ])("greets on %s", (day, message, motif) => {
    expect(specialDateFor(noon(day))).toEqual({ message, motif });
  });

  it.each([
    ["2026-12-24", "Mañana es Navidad.", "festive"],
    ["2026-12-31", "Mañana es Año Nuevo.", "gold"],
    ["2027-05-24", "Mañana es 25 de Mayo.", "cockade"],
    ["2027-06-19", "Mañana es el Día de la Bandera.", "flag"],
    ["2027-07-08", "Mañana es el Día de la Independencia.", "cockade"],
  ])("announces it the day before, on %s", (day, message, motif) => {
    expect(specialDateFor(noon(day))).toEqual({ message, motif });
  });

  it.each(["2027-03-23", "2027-04-01", "2027-04-30"])("shows nothing on the eve of a date without one: %s", (day) => {
    expect(specialDateFor(noon(day))).toBeUndefined();
  });

  it.each(["2026-12-26", "2027-01-02", "2027-05-26", "2027-08-10"])("shows nothing on an ordinary day: %s", (day) => {
    expect(specialDateFor(noon(day))).toBeUndefined();
  });

  it("changes at midnight in Buenos Aires, not in UTC", () => {
    expect(specialDateFor(new Date("2026-12-26T02:59:00Z"))?.message).toBe("Feliz Navidad.");
    expect(specialDateFor(new Date("2026-12-26T03:00:00Z"))).toBeUndefined();
  });
});
