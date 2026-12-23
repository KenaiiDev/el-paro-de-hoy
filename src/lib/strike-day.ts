import type { AnnouncedStrike } from "@/types/strike";
import { isTodayInBuenosAires, toBuenosAiresIsoDate } from "@/lib/time";

/** What a sector's status and a general strike have in common. */
interface StrikeState {
  isStrikeActive: boolean;
  lastUpdate: string;
  announced?: AnnouncedStrike;
  affectedLines?: string[];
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
    if (!current.affectedLines) return withAnnouncement(current);
    const affectedLines = Array.from(new Set([...current.affectedLines, ...(previous.affectedLines ?? [])]));
    return withAnnouncement({ ...current, affectedLines });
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
