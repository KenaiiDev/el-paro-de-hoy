import { describe, expect, it } from "vitest";
import { SECTORS, getSector } from "@/lib/sectors";
import { bodyConfirmsSector, classifyHeadline } from "@/lib/scraper/classifier";
import { FIXTURE_NOW, HEADLINE_FIXTURES } from "./headlines.fixtures";

describe("classifyHeadline (fixtures)", () => {
  it.each(HEADLINE_FIXTURES)("$title", ({ title, expected }) => {
    const actual: Record<string, string> = {};
    const unexpectedActive: string[] = [];

    for (const sector of SECTORS) {
      const { verdict, reason } = classifyHeadline(title, sector, FIXTURE_NOW);
      if (sector.id in expected) actual[sector.id] = verdict;
      else if (verdict === "active") unexpectedActive.push(`${sector.id} (${reason})`);
    }

    expect(actual).toEqual(expected);
    expect(unexpectedActive).toEqual([]);
  });
});

describe("métricas del clasificador sobre los fixtures", () => {
  it("precisión y recall de 'active' por encima del umbral", () => {
    let tp = 0;
    let fp = 0;
    let fn = 0;

    for (const fixture of HEADLINE_FIXTURES) {
      for (const sector of SECTORS) {
        const expectedActive = fixture.expected[sector.id] === "active";
        const predictedActive =
          classifyHeadline(fixture.title, sector, FIXTURE_NOW).verdict === "active";
        if (predictedActive && expectedActive) tp++;
        else if (predictedActive) fp++;
        else if (expectedActive) fn++;
      }
    }

    const precision = tp / (tp + fp);
    const recall = tp / (tp + fn);
    console.info(
      `[clasificador] precisión ${(precision * 100).toFixed(1)}% · recall ${(recall * 100).toFixed(1)}% (tp=${tp} fp=${fp} fn=${fn})`
    );

    expect(precision).toBeGreaterThanOrEqual(0.95);
    expect(recall).toBeGreaterThanOrEqual(0.9);
  });
});

describe("bodyConfirmsSector", () => {
  const colectivo = getSector("colectivo");
  const tren = getSector("tren");

  it("confirma cuando el cuerpo menciona el sector cerca del paro", () => {
    const body = "El paro de transporte afecta hoy a los colectivos de 40 líneas del AMBA.";
    expect(bodyConfirmsSector(body, colectivo)).toBe(true);
  });

  it("no confirma si el sector funciona con normalidad", () => {
    const body = "Pese al paro, los trenes funcionan con normalidad en todas las líneas.";
    expect(bodyConfirmsSector(body, tren)).toBe(false);
  });

  // Sentences from the coverage of the CGT strike of 21/12/2026: only the subway stopped.
  describe("on a general strike that a union does not join", () => {
    const subte = getSector("subte");
    const intro = "Cómo afecta el paro de la CGT a los colectivos, los trenes y los subtes. ";

    it.each([
      "La UTA confirmó que no adhiere a la protesta y los colectivos funcionan con total normalidad.",
      "Los colectivos no acataron la medida.",
      "La decisión de la UTA permitirá que los colectivos funcionen como una de las principales alternativas.",
      "La UTA decidió no adherirse al paro.",
    ])("does not confirm buses: %s", (sentence) => {
      expect(bodyConfirmsSector(intro + sentence, colectivo)).toBe(false);
    });

    it.each([
      "La Fraternidad y la Unión Ferroviaria resolvieron no paralizar los servicios durante el paro.",
      "La Fraternidad y la Unión Ferroviaria decidieron no detener los servicios.",
      "En el caso de los trenes, los gremios resolvieron mantener los servicios durante el paro.",
    ])("does not confirm trains: %s", (sentence) => {
      expect(bodyConfirmsSector(intro + sentence, tren)).toBe(false);
    });

    it("tells apart the sectors that one sentence contrasts", () => {
      const body =
        "La UTA y La Fraternidad confirmaron que los colectivos y trenes funcionarán con normalidad, mientras que los subtes harán un paro escalonado.";
      expect(bodyConfirmsSector(body, colectivo)).toBe(false);
      expect(bodyConfirmsSector(body, tren)).toBe(false);
      expect(bodyConfirmsSector(body, subte)).toBe(true);
    });

    it("does not take a demand for minimum service as a confirmation, nor as a denial", () => {
      const demand =
        "Ante las medidas de fuerza, el Gobierno porteño intimó a garantizar los servicios mínimos de colectivos y subtes.";
      expect(bodyConfirmsSector(demand, colectivo)).toBe(false);
      expect(bodyConfirmsSector(`${demand} Los subtes harán un paro escalonado.`, subte)).toBe(true);
    });

    it("does not take a sentence that only asks as a confirmation", () => {
      expect(bodyConfirmsSector(intro, colectivo)).toBe(false);
    });
  });

  it("no confirma si el sector no aparece", () => {
    const body = "El paro de transporte afecta a los colectivos.";
    expect(bodyConfirmsSector(body, tren)).toBe(false);
  });
});

describe("classifyHeadline with the article's publication date", () => {
  const colectivo = getSector("colectivo");
  // Thursday 26/11/2026, noon in Buenos Aires.
  const now = new Date("2026-11-26T15:00:00Z");
  const yesterday = "2026-11-25T15:00:00Z";

  it("reads yesterday's 'mañana' as a strike today", () => {
    expect(classifyHeadline("Paro de colectivos mañana en el AMBA", colectivo, now, yesterday)).toMatchObject({
      verdict: "active",
      timing: "today",
    });
  });

  it("reads yesterday's 'hoy' as a strike of another day", () => {
    expect(classifyHeadline("Paro de colectivos hoy en el AMBA", colectivo, now, yesterday)).toMatchObject({
      verdict: "past",
      timing: "past",
    });
  });

  it("keeps today's reading when the date is unknown", () => {
    expect(classifyHeadline("Paro de colectivos mañana en el AMBA", colectivo, now, null).verdict).toBe("announced");
  });
});

describe("classifyHeadline announcedFor", () => {
  const colectivo = getSector("colectivo");
  // Thursday 26/11/2026, noon in Buenos Aires.
  const now = new Date("2026-11-26T15:00:00Z");

  it("gives the day an announced strike happens", () => {
    expect(classifyHeadline("Paro de colectivos el viernes en el AMBA", colectivo, now)).toMatchObject({
      verdict: "announced",
      announcedFor: "2026-11-27",
    });
  });

  it("leaves it out when the headline does not say the day", () => {
    const result = classifyHeadline("La UTA anunció un paro de colectivos", colectivo, now);
    expect(result.verdict).toBe("announced");
    expect(result.announcedFor).toBeUndefined();
  });

  it("leaves it out of a strike today", () => {
    expect(classifyHeadline("Paro de colectivos hoy en el AMBA", colectivo, now).announcedFor).toBeUndefined();
  });
});

describe("classifyHeadline on local strikes of a national sector", () => {
  // Monday 21/12/2026, 12:00 in Buenos Aires.
  const now = new Date("2026-12-21T15:00:00Z");
  const verdict = (title: string, id: "banking" | "aeronautic") =>
    classifyHeadline(title, getSector(id), now, "2026-12-21T13:00:00Z").verdict;

  // The first three put banks on strike for the whole country on 21/12/2026.
  it.each([
    ["banking", "Bancarios de Río Cuarto paran cuatro horas hoy en adhesión al paro de la CGT"],
    ["banking", "Los bancarios de Santiago del Estero adhirieron hoy al paro de actividades"],
    ["banking", "Los bancos también paran hoy parcialmente en Tierra del Fuego y se suspende la atención al público"],
    ["banking", "Ushuaia: paro bancario hoy"],
    ["aeronautic", "Paro hoy en el aeropuerto de Córdoba: qué vuelos se cancelan"],
  ] as const)("%s ignores: %s", (id, title) => {
    expect(verdict(title, id)).toBe("irrelevant");
  });

  it.each([
    ["banking", "Paro de bancos hoy: qué días y horarios tenés para retirar efectivo antes de Navidad"],
    ["banking", "Paro bancario nacional hoy: cómo funcionan los bancos en Córdoba"],
    ["banking", "Paro bancario hoy en Córdoba, Mendoza, Salta y Tucumán"],
    ["aeronautic", "Paro de pilotos hoy: cancelan los vuelos a Córdoba y Mendoza"],
    ["aeronautic", "Paro aeronáutico hoy en Aeroparque: demoras en los vuelos de Bariloche"],
  ] as const)("%s still reports: %s", (id, title) => {
    expect(verdict(title, id)).toBe("active");
  });
});
