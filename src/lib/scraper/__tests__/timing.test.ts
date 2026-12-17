import { describe, expect, it } from "vitest";
import { normalize } from "@/lib/scraper/text";
import { detectTiming, resolveTiming } from "@/lib/scraper/timing";

// Jueves 26/11/2026, 12:00 en Buenos Aires.
const NOW = new Date("2026-11-26T15:00:00Z");

describe("detectTiming", () => {
  it.each([
    ["paro hoy", "today"],
    ["paro este jueves", "today"],
    ["paro el jueves 26 de noviembre", "today"],
    ["paro el 26/11", "today"],
    ["demoras esta manana en el roca", "today"],
    ["paro manana", "future"],
    ["paro manana viernes", "future"],
    ["paro el viernes", "future"],
    ["paro el proximo jueves", "future"],
    ["paro el 2 de diciembre", "future"],
    ["hoy anuncian paro para el lunes", "future"],
    ["paro hoy y manana", "today"],
    ["uta anuncio un paro", "future"],
    ["el paro de ayer", "past"],
    ["paro el 20 de noviembre", "past"],
    ["tras el paro se normalizo el servicio", "past"],
    ["paro de colectivos: que lineas no funcionan", "unknown"],
  ])("%s → %s", (text, expected) => {
    expect(detectTiming(normalize(text), NOW)).toBe(expected);
  });

  describe("resolves relative words against the article's publication date", () => {
    // NOW is Thursday 26/11; publication dates are noon in Buenos Aires.
    const MONDAY = "2026-11-23T15:00:00Z";
    const TUESDAY = "2026-11-24T15:00:00Z";
    const WEDNESDAY = "2026-11-25T15:00:00Z";
    const THURSDAY = "2026-11-26T13:00:00Z";

    it.each([
      ["paro manana", WEDNESDAY, "today"],
      ["paro hoy", WEDNESDAY, "past"],
      ["paro el jueves", TUESDAY, "today"],
      ["paro el miercoles", MONDAY, "past"],
      ["paro martes y jueves", MONDAY, "today"],
      ["paro el viernes", TUESDAY, "future"],
      ["paro el 26 de noviembre", TUESDAY, "today"],
      ["para manana anuncian paro", WEDNESDAY, "today"],
      ["el paro de ayer", WEDNESDAY, "past"],
      ["uta anuncio un paro", WEDNESDAY, "future"],
      ["paro manana", THURSDAY, "future"],
      ["paro hoy", THURSDAY, "today"],
    ])("%s, published %s → %s", (text, publishedAt, expected) => {
      expect(detectTiming(normalize(text), NOW, publishedAt)).toBe(expected);
    });

    it("treats an unknown or future publication date as today", () => {
      expect(detectTiming("paro manana", NOW, null)).toBe("future");
      expect(detectTiming("paro hoy", NOW, "2026-11-27T15:00:00Z")).toBe("today");
    });
  });

  it("interpreta fechas de enero como el año siguiente si estamos en diciembre", () => {
    const december = new Date("2026-12-30T15:00:00Z");
    expect(detectTiming("paro el 2 de enero", december)).toBe("future");
  });
});

describe("resolveTiming", () => {
  // NOW is Thursday 26/11/2026.
  it.each([
    ["paro hoy", "today", "2026-11-26"],
    ["paro el viernes", "future", "2026-11-27"],
    ["paro manana", "future", "2026-11-27"],
    ["paro el 2 de diciembre", "future", "2026-12-02"],
    ["paro el martes y el viernes", "future", "2026-11-27"],
    ["uta anuncio un paro", "future", null],
    ["paro el proximo mes", "future", null],
    ["el paro de ayer", "past", null],
  ])("%s → %s on %s", (text, timing, date) => {
    expect(resolveTiming(normalize(text), NOW)).toEqual({ timing, date });
  });

  it("resolves the announced day from the article's publication date", () => {
    // Published Tuesday 24/11: "el viernes" is Friday 27/11.
    expect(resolveTiming(normalize("paro el viernes"), NOW, "2026-11-24T15:00:00Z")).toEqual({
      timing: "future",
      date: "2026-11-27",
    });
  });
});
