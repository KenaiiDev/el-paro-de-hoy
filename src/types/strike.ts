export type SectorId =
  | "subte"
  | "tren"
  | "colectivo"
  | "aeronautic"
  | "education"
  | "health"
  | "public-admin"
  | "banking"
  | "logistics"
  | "justice";

export interface SectorStatus {
  id: SectorId;
  isStrikeActive: boolean;
  affectedLines: string[];
  headline?: string;
  /** Article behind `headline`, linked from the card as the strike's source. */
  sourceUrl?: string;
  lastUpdate: string;
  /** The nearest strike announced for a later day, if any. */
  announced?: AnnouncedStrike;
}

export interface AnnouncedStrike {
  /** Day of the strike, `YYYY-MM-DD` in Buenos Aires. */
  date: string;
  headline: string;
  url: string;
}
