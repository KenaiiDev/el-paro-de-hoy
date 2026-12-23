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

/** What a notice or a history record is about: one sector, or a general strike, which is not a sector. */
export type StrikeScope = SectorId | "general";

/**
 * A general strike (CGT). It never puts a sector on strike by itself: each
 * sector needs an article of its own.
 */
export interface GeneralStrike {
  id: "general";
  isStrikeActive: boolean;
  headline?: string;
  sourceUrl?: string;
  lastUpdate: string;
  announced?: AnnouncedStrike;
  /** Last day (`YYYY-MM-DD`) it was active. */
  lastActiveOn?: string;
}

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
