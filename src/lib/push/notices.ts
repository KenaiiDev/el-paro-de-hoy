import type { GeneralStrike, SectorStatus, StrikeHours, StrikeScope } from "@/types/strike";
import { getSector } from "@/lib/sectors";
import { isAnnounced } from "@/lib/status-summary";
import { isStrikeOver } from "@/lib/strike-day";
import { formatAnnouncedDate, hoursText, strikeTitle } from "@/lib/strike-copy";
import { BUENOS_AIRES_TZ, toBuenosAiresIsoDate } from "@/lib/time";

export type NoticeKind = "active" | "announced" | "lifted";

export interface Notice {
  kind: NoticeKind;
  /** "general" reaches every subscriber, whatever sectors they chose. */
  sector: StrikeScope;
  /** Day of the strike, `YYYY-MM-DD` in Buenos Aires. */
  date: string;
  headline: string;
  /** Hours of today's strike, when they are known by the time it is notified. */
  hours?: StrikeHours;
}

/** What subscribers of a sector were already told. */
export interface NoticeLog {
  /** Day of the last strike notified as active. */
  activeOn?: string;
  /** Upcoming days already notified as announced. */
  announced: string[];
  /** Day of the last lifted notice: at most one a day, so conflicting news cannot cause a stream of them. */
  liftedOn?: string;
  /** When the last strike was notified. */
  noticedAt?: string;
}

/** The article that says a strike was lifted. */
export interface LiftedArticle {
  headline: string;
  publishedAt: string | null;
}

interface PlanContext {
  log: NoticeLog | null;
  lift?: LiftedArticle;
  now: Date;
}

/**
 * Compares what the page shows with what subscribers already know. Working from
 * a log, and not from the previous status, means a run that fails or falls in
 * the quiet hours loses nothing: the next one sends what is still pending.
 */
export function planNotices(
  status: SectorStatus | GeneralStrike,
  { log: previous, lift, now }: PlanContext
): { notices: Notice[]; log: NoticeLog } {
  const today = toBuenosAiresIsoDate(now);
  const log: NoticeLog = { ...previous, announced: (previous?.announced ?? []).filter((d) => d >= today) };
  const notices: Notice[] = [];
  const sector = status.id;

  if (status.isStrikeActive) {
    // One found when it already ended is no news; if it is extended, the next run tells.
    if (log.activeOn !== today && !isStrikeOver(status, now)) {
      notices.push({ kind: "active", sector, date: today, headline: status.headline ?? "", ...(status.hours && { hours: status.hours }) });
      log.activeOn = today;
      log.noticedAt = now.toISOString();
    }
    return { notices, log };
  }

  const announced = isAnnounced(status) ? status.announced : undefined;

  const liftedDate =
    log.activeOn === today ? today : [...log.announced].sort().find((date) => date !== announced?.date);
  if (lift && liftedDate && log.liftedOn !== today && isNewerThanNotice(lift, log)) {
    notices.push({ kind: "lifted", sector, date: liftedDate, headline: lift.headline });
    log.liftedOn = today;
    delete log.activeOn;
    log.announced = log.announced.filter((date) => date === announced?.date);
  }

  if (announced && !log.announced.includes(announced.date)) {
    notices.push({ kind: "announced", sector, date: announced.date, headline: announced.headline });
    log.announced = [...log.announced, announced.date];
    log.noticedAt = now.toISOString();
  }

  return { notices, log };
}

/** The feed keeps articles for days: an older one talks about a previous strike. */
function isNewerThanNotice(lift: LiftedArticle, log: NoticeLog): boolean {
  if (!lift.publishedAt || !log.noticedAt) return false;
  return new Date(lift.publishedAt) > new Date(log.noticedAt);
}

const QUIET_UNTIL_HOUR = 5;

const hourFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: BUENOS_AIRES_TZ,
  hour: "numeric",
  hourCycle: "h23",
});

/** From midnight to 5:00 in Buenos Aires nobody is notified. */
export function isQuietHour(now: Date): boolean {
  return Number(hourFormat.format(now)) < QUIET_UNTIL_HOUR;
}

export interface PushMessage {
  title: string;
  body: string;
}

const listFormat = new Intl.ListFormat("es", { style: "long", type: "conjunction" });

const GROUP_LABELS: Record<NoticeKind, string> = {
  active: "Paro hoy",
  announced: "Anunciado",
  lifted: "Se levantó",
};

/** One message for everything a subscriber has to know after a run. */
export function composeMessage(notices: Notice[], now: Date): PushMessage {
  if (notices.length === 1) return { title: singleTitle(notices[0], now), body: singleBody(notices[0]) };

  const today = toBuenosAiresIsoDate(now);
  // A general strike is not one more sector of the list: it gets its own line.
  const general = notices.filter((n) => n.sector === "general").map((n) => `${singleTitle(n, now)}${hoursSuffix(n)}`);
  const lines = (["active", "announced", "lifted"] as const).flatMap((kind) => {
    const names = notices
      .flatMap((n) => {
        if (n.kind !== kind || n.sector === "general") return [];
        const { name } = getSector(n.sector);
        return [n.date === today ? `${name}${hoursSuffix(n)}` : `${name} (${formatAnnouncedDate(n.date)})`];
      });
    return names.length > 0 ? [`${GROUP_LABELS[kind]}: ${listFormat.format(names)}`] : [];
  });
  return { title: "Novedades sobre paros", body: [...general, ...lines].join("\n") };
}

function singleBody({ hours, headline }: Notice): string {
  return hours ? `${hoursText(hours)}. ${headline}` : headline;
}

/** " (de 11 a 15)": in a list there is no room for how the lines take turns. */
function hoursSuffix({ hours }: Notice): string {
  if (!hours) return "";
  const text = hoursText({ from: hours.from, to: hours.to });
  return ` (${text.charAt(0).toLowerCase()}${text.slice(1)})`;
}

function singleTitle({ kind, sector, date }: Notice, now: Date): string {
  const title = strikeTitle(sector);
  if (kind === "active") return `${title} hoy`;
  if (kind === "announced") return `${title} anunciado para el ${formatAnnouncedDate(date)}`;
  const lifted = `Se levantó el ${title.charAt(0).toLowerCase()}${title.slice(1)}`;
  return date === toBuenosAiresIsoDate(now) ? lifted : `${lifted} del ${formatAnnouncedDate(date)}`;
}
