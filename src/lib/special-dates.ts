import { addDays, toBuenosAiresDate } from "./time";

export type SpecialDateMotif = "festive" | "gold" | "scarf" | "ribbon" | "ink" | "cockade" | "flag";

export interface SpecialDate {
  message: string;
  motif: SpecialDateMotif;
}

interface SpecialDateConfig extends SpecialDate {
  /** 1-12 */
  month: number;
  day: number;
  /** Message for the day before. Without one, nothing is shown that day. */
  eve?: string;
}

/** Always the historical date, even when the public holiday is moved to another day. */
const SPECIAL_DATES: readonly SpecialDateConfig[] = [
  { month: 1, day: 1, message: "Feliz Año Nuevo.", eve: "Mañana es Año Nuevo.", motif: "gold" },
  { month: 3, day: 24, message: "Memoria, Verdad y Justicia.", motif: "scarf" },
  { month: 4, day: 2, message: "A los caídos y veteranos de Malvinas.", motif: "ribbon" },
  { month: 5, day: 1, message: "Feliz Día de los Trabajadores.", motif: "ink" },
  { month: 5, day: 25, message: "Feliz 25 de Mayo.", eve: "Mañana es 25 de Mayo.", motif: "cockade" },
  { month: 6, day: 20, message: "Feliz Día de la Bandera.", eve: "Mañana es el Día de la Bandera.", motif: "flag" },
  {
    month: 7,
    day: 9,
    message: "Feliz Día de la Independencia.",
    eve: "Mañana es el Día de la Independencia.",
    motif: "cockade",
  },
  { month: 12, day: 25, message: "Feliz Navidad.", eve: "Mañana es Navidad.", motif: "festive" },
];

/** The special date to mention at `now`, by the calendar of Buenos Aires. */
export function specialDateFor(now: Date): SpecialDate | undefined {
  const today = toBuenosAiresDate(now);
  const tomorrow = addDays(today, 1);

  for (const { month, day, message, eve, motif } of SPECIAL_DATES) {
    if (month === today.month && day === today.day) return { message, motif };
    if (eve && month === tomorrow.month && day === tomorrow.day) return { message: eve, motif };
  }
  return undefined;
}
