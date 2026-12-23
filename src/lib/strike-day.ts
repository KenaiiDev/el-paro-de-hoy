import type { AnnouncedStrike, StrikeHours } from "@/types/strike";
import { isTodayInBuenosAires, minutesInBuenosAires, toBuenosAiresIsoDate } from "@/lib/time";

/** What a sector's status and a general strike have in common. */
interface StrikeState {
  isStrikeActive: boolean;
  lastUpdate: string;
  announced?: AnnouncedStrike;
  affectedLines?: string[];
  hours?: StrikeHours;
}

/** Saying "it is over" by mistake is worse than saying it late, so one outlet is not enough. */
const OUTLETS_TO_END = 2;

/**
 * Whether today's strike already ended, going by the hours announced. It stays
 * `isStrikeActive`: there was a strike today, and an article may still extend it.
 */
export function isStrikeOver(
  strike: Pick<StrikeState, "isStrikeActive" | "hours"> | undefined,
  now: Date = new Date()
): boolean {
  if (!strike?.isStrikeActive || !strike.hours) return false;
  return (strike.hours.outlets ?? 0) >= OUTLETS_TO_END && minutesInBuenosAires(now) >= strike.hours.to;
}

/** An article read earlier may be the only one with the hours, or one of those that agreed on them. */
function keepHours(previous: StrikeHours | undefined, current: StrikeHours | undefined): StrikeHours | undefined {
  if (!current || !previous) return current ?? previous;
  if (current.from !== previous.from || current.to !== previous.to) return current;
  const lines = current.lines ?? previous.lines;
  const outlets = Math.max(current.outlets ?? 0, previous.outlets ?? 0);
  return { ...current, ...(lines && { lines }), outlets };
}

interface RunContext {
  /** True when this run classified an article as a lifted strike. */
  lifted: boolean;
  now: Date;
}

/**
 * A strike lasts the whole day. An article can drop out of the news feed between
 * runs, so a strike detected earlier today stays active until midnight in
 * Buenos Aires, unless this run finds that it was lifted.
 */
export function keepTodaysStrike<T extends StrikeState>(
  previous: T | null,
  current: T,
  { lifted, now }: RunContext
): T {
  const activeToday =
    previous !== null && previous.isStrikeActive && isTodayInBuenosAires(previous.lastUpdate, now);

  const announced = keepAnnouncement(previous, current, { lifted, now });
  const withAnnouncement = (s: T): T => {
    const result = { ...s, announced };
    if (!announced) delete result.announced;
    return result;
  };

  if (!activeToday || lifted) return withAnnouncement(current);

  if (current.isStrikeActive) {
    // Items named earlier today still count: a later article may list fewer of them.
    const hours = keepHours(previous.hours, current.hours);
    const withHours = hours ? { ...current, hours } : current;
    if (!current.affectedLines) return withAnnouncement(withHours);
    const affectedLines = Array.from(new Set([...current.affectedLines, ...(previous.affectedLines ?? [])]));
    return withAnnouncement({ ...withHours, affectedLines });
  }

  return withAnnouncement({ ...previous, lastUpdate: current.lastUpdate });
}

/**
 * An announcement can leave the news feed days before the strike, so an earlier
 * one stays until its day arrives, unless this run finds the strike was lifted.
 */
function keepAnnouncement(
  previous: StrikeState | null,
  current: StrikeState,
  { lifted, now }: RunContext
): AnnouncedStrike | undefined {
  if (current.announced) return current.announced;
  const earlier = previous?.announced;
  if (lifted || !earlier || earlier.date <= toBuenosAiresIsoDate(now)) return undefined;
  return earlier;
}
