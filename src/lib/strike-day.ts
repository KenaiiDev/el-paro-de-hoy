import { SectorStatus } from "@/types/strike";
import { isTodayInBuenosAires } from "@/lib/time";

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
export function keepTodaysStrike(
  previous: SectorStatus | null,
  current: SectorStatus,
  { lifted, now }: RunContext
): SectorStatus {
  const activeToday =
    previous !== null && previous.isStrikeActive && isTodayInBuenosAires(previous.lastUpdate, now);

  if (!activeToday || lifted) return current;

  if (current.isStrikeActive) {
    // Items named earlier today still count: a later article may list fewer of them.
    const affectedLines = Array.from(new Set([...current.affectedLines, ...previous.affectedLines]));
    return { ...current, affectedLines };
  }

  return { ...previous, lastUpdate: current.lastUpdate };
}
