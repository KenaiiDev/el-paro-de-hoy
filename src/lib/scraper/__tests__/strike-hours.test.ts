import { describe, expect, it } from "vitest";
import { getSector } from "@/lib/sectors";
import { agreeOnHours, extractStrikeHours, type HoursSource } from "@/lib/scraper/strike-hours";

const h = (hours: number) => hours * 60;
const NOW = new Date("2026-12-21T13:00:00Z");
const subte = getSector("subte");
const banking = getSector("banking");
const ate = getSector("public-admin");
const read = (text: string, scope: Parameters<typeof extractStrikeHours>[1]) => extractStrikeHours(text, scope, NOW, "2026-12-21T11:00:00Z");

const SUBWAY_SCHEDULE = [
  { line: "Subte A", from: h(14), to: h(15) },
  { line: "Subte B", from: h(12), to: h(13) },
  { line: "Subte C", from: h(12), to: h(13) },
  { line: "Subte D", from: h(11), to: h(12) },
  { line: "Subte E", from: h(13), to: h(14) },
  { line: "Subte H", from: h(11), to: h(12) },
  { line: "Premetro", from: h(13), to: h(14) },
];

// Every sentence comes from the coverage of 21/12/2026.
describe("extractStrikeHours on the subway schedule", () => {
  it.each([
    ["perfil", "El servicio de subterráneos y Premetro funcionará con interrupciones escalonadas entre las 11 y las 15 dispuestas por los Metrodelegados. Las líneas D y H frenarán de 11 a 12; las líneas B y C, de 12 a 13; la línea E y el Premetro, de 13 a 14; y la línea A, de 14 a 15."],
    ["tn", "El cronograma es el siguiente:Línea D y H: paro entre las 11 y las 12Línea B y C: paro entre las 12 y las 13Línea E y Premetro: paro entre las 13 y las 14Línea A: paro entre las 14 y las 15El resto de los servicios funcionará normalmente."],
    ["infobae", "Línea D: de 11 a 12. Línea H: de 11 a 12. Línea B: de 12 a 13. Línea C: de 12 a 13. Línea E: de 13 a 14. Premetro: de 13 a 14. Línea A: de 14 a 15."],
    ["2urbanos", "Interrupciones de una hora por línea: De 11 a 12 horas: líneas D y H. De 12 a 13 horas: líneas B y C. De 13 a 14 horas: línea E y Premetro. De 14 a 15 horas: línea A."],
    ["puraciudad", "En el Subte y el Premetro habrá interrupciones escalonadas entre las 11 y las 15, de acuerdo con el siguiente cronograma: las líneas D y H suspenderán el servicio de 11 a 12; las líneas B y C, de 12 a 13; la línea E y el Premetro, de 13 a 14; y la línea A, de 14 a 15."],
    ["bigbangnews", "Entre las 11 y las 15, las seis líneas y el Premetro irán deteniéndose por turnos. Primero, las líneas D y H, de 11 a 12. Después será el turno de la B y la C, de 12 a 13; luego, de la E y el Premetro, de 13 a 14, y el cierre quedará a cargo de la línea A, sin servicio entre las 14 y las 15."],
  ])("reads it as %s writes it", (_, text) => {
    expect(read(text, subte)).toEqual({ from: h(11), to: h(15), staggered: true, lines: SUBWAY_SCHEDULE });
  });

  it("reads the whole range when there is no schedule by line", () => {
    expect(read("El subte tendrá interrupciones escalonadas entre las 11 y las 15.", subte)).toEqual({ from: h(11), to: h(15), staggered: true });
  });
});

describe("extractStrikeHours", () => {
  const MIXED =
    "La CGT realiza este lunes 21 de diciembre un paro de cuatro horas (de 10 a 14) en rechazo a las políticas del Gobierno. " +
    "En el AMBA, la medida de fuerza de los trabajadores bancarios se extenderá entre las 13 y las 17 horas. " +
    "En paralelo, la Asociación Trabajadores del Estado (ATE) realiza un paro nacional de 24 horas.";

  it("tells apart the hours of each strike in one article", () => {
    expect(read(MIXED, "general")).toEqual({ from: h(10), to: h(14) });
    expect(read(MIXED, banking)).toEqual({ from: h(13), to: h(17) });
    expect(read(MIXED, ate)).toEqual({ from: 0, to: h(24) });
    expect(read(MIXED, subte)).toBeUndefined();
  });

  it("reads the hours of a union's measure", () => {
    const text = "En el Área Metropolitana de Buenos Aires, la medida de la Asociación Bancaria se desarrollará entre las 13 y las 17.";
    expect(read(text, banking)).toEqual({ from: h(13), to: h(17) });
  });

  it("reads half hours", () => {
    expect(read("El paro de subte será de 10:30 a 12.15.", subte)).toEqual({ from: 630, to: 735 });
  });

  it.each([
    ["opening hours", "Por el paro, los bancos atenderán al público de 10 a 13.", banking],
    ["another city", "En Mar del Plata, el paro de los bancarios será entre las 11 y las 13.", banking],
    ["another day", "El paro bancario de mañana será de 10 a 14.", banking],
    ["a demand", "Otros sectores le reclaman a la CGT un paro general de 24 horas.", "general"],
    ["something that is not a time", "El paro de subte afectó a entre 10 y 14 estaciones.", subte],
    ["no hours", "Hay paro de subte.", subte],
  ] as const)("ignores %s", (_, text, scope) => {
    expect(read(text, scope)).toBeUndefined();
  });
});

describe("agreeOnHours", () => {
  const source = (outlet: string, from: number, to: number, lines?: HoursSource["hours"]["lines"]): HoursSource => ({
    outlet,
    hours: { from: h(from), to: h(to), ...(lines && { lines, staggered: true as const }) },
  });

  it("takes the hours most outlets give", () => {
    expect(agreeOnHours([source("a", 10, 14), source("b", 11, 15), source("c", 11, 15)])).toMatchObject({ from: h(11), to: h(15), outlets: 2 });
  });

  it("counts an outlet once", () => {
    expect(agreeOnHours([source("a", 10, 14), source("a", 10, 14), source("b", 11, 15), source("c", 11, 15)])).toMatchObject({ from: h(11) });
  });

  it("says nothing when they contradict each other without a majority", () => {
    expect(agreeOnHours([source("a", 10, 14), source("b", 11, 15)])).toBeUndefined();
    expect(agreeOnHours([])).toBeUndefined();
  });

  it("keeps the fullest schedule among those that agree", () => {
    const lines = [{ line: "Subte A", from: h(14), to: h(15) }, { line: "Subte D", from: h(11), to: h(12) }];
    expect(agreeOnHours([source("a", 11, 15), source("b", 11, 15, lines)])).toEqual({ from: h(11), to: h(15), staggered: true, lines, outlets: 2 });
  });
});
