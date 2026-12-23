import { describe, expect, it } from "vitest";
import { composeMessage, isQuietHour, planNotices, type Notice, type NoticeLog } from "@/lib/push/notices";
import type { SectorStatus } from "@/types/strike";

const NOW = new Date("2026-12-23T12:00:00Z"); // Wednesday, 9:00 in Buenos Aires
const status = (extra: Partial<SectorStatus> = {}): SectorStatus => ({
  id: "banking",
  isStrikeActive: false,
  affectedLines: [],
  lastUpdate: NOW.toISOString(),
  ...extra,
});
const ACTIVE = status({ isStrikeActive: true, headline: "Paro de bancos hoy", sourceUrl: "https://example.com/a" });
const announcedFor = (date: string) =>
  status({ announced: { date, headline: "Paro de bancos anunciado", url: "https://example.com/b" } });
const lift = (publishedAt: string | null = "2026-12-23T11:30:00.000Z") => ({
  headline: "La Bancaria levantó el paro",
  publishedAt,
});
const noticedEarlier = (log: Partial<NoticeLog>): NoticeLog => ({
  announced: [],
  noticedAt: "2026-12-23T10:00:00.000Z",
  ...log,
});

describe("planNotices", () => {
  it("notifies a strike active today once", () => {
    const first = planNotices(ACTIVE, { log: null, now: NOW });
    expect(first.notices).toEqual([
      { kind: "active", sector: "banking", date: "2026-12-23", headline: "Paro de bancos hoy" },
    ]);
    expect(planNotices(ACTIVE, { log: first.log, now: NOW }).notices).toEqual([]);
  });

  it("notifies the next day of the same strike again", () => {
    const { notices } = planNotices(ACTIVE, { log: noticedEarlier({ activeOn: "2026-12-22" }), now: NOW });
    expect(notices.map((n) => n.kind)).toEqual(["active"]);
  });

  it("notifies an announced strike once per date", () => {
    const first = planNotices(announcedFor("2026-12-24"), { log: null, now: NOW });
    expect(first.notices).toMatchObject([{ kind: "announced", date: "2026-12-24" }]);
    expect(planNotices(announcedFor("2026-12-24"), { log: first.log, now: NOW }).notices).toEqual([]);

    const second = planNotices(announcedFor("2026-12-28"), { log: first.log, now: NOW });
    expect(second.notices).toMatchObject([{ kind: "announced", date: "2026-12-28" }]);
    expect(planNotices(announcedFor("2026-12-24"), { log: second.log, now: NOW }).notices).toEqual([]);
  });

  it("notifies again when the announced day arrives and the strike is on", () => {
    const { notices } = planNotices(ACTIVE, { log: noticedEarlier({ announced: ["2026-12-23"] }), now: NOW });
    expect(notices.map((n) => n.kind)).toEqual(["active"]);
  });

  it("notifies nothing for a sector without strikes", () => {
    expect(planNotices(status(), { log: null, now: NOW }).notices).toEqual([]);
  });

  describe("a lifted strike", () => {
    it("is notified once when the strike had been notified", () => {
      const log = noticedEarlier({ activeOn: "2026-12-23" });
      const first = planNotices(status(), { log, lift: lift(), now: NOW });
      expect(first.notices).toEqual([
        { kind: "lifted", sector: "banking", date: "2026-12-23", headline: "La Bancaria levantó el paro" },
      ]);
      expect(planNotices(status(), { log: first.log, lift: lift(), now: NOW }).notices).toEqual([]);
    });

    it("is notified for a strike announced for a later day", () => {
      const log = noticedEarlier({ announced: ["2026-12-24"] });
      expect(planNotices(status(), { log, lift: lift(), now: NOW }).notices).toMatchObject([
        { kind: "lifted", date: "2026-12-24" },
      ]);
    });

    it("is not notified when nobody heard of the strike", () => {
      expect(planNotices(status(), { log: null, lift: lift(), now: NOW }).notices).toEqual([]);
      const yesterdays = noticedEarlier({ activeOn: "2026-12-22" });
      expect(planNotices(status(), { log: yesterdays, lift: lift(), now: NOW }).notices).toEqual([]);
    });

    it("is not notified because the strike left the news", () => {
      const log = noticedEarlier({ activeOn: "2026-12-23" });
      expect(planNotices(status(), { log, now: NOW }).notices).toEqual([]);
    });

    it("is not notified from an article older than the notice, or undated", () => {
      const log = noticedEarlier({ announced: ["2026-12-24"] });
      expect(planNotices(status(), { log, lift: lift("2026-12-22T15:00:00.000Z"), now: NOW }).notices).toEqual([]);
      expect(planNotices(status(), { log, lift: lift(null), now: NOW }).notices).toEqual([]);
    });

    it("is not notified while the page still shows that strike", () => {
      const active = noticedEarlier({ activeOn: "2026-12-23" });
      expect(planNotices(ACTIVE, { log: active, lift: lift(), now: NOW }).notices).toEqual([]);
      const announced = noticedEarlier({ announced: ["2026-12-24"] });
      expect(planNotices(announcedFor("2026-12-24"), { log: announced, lift: lift(), now: NOW }).notices).toEqual([]);
    });

    it("lets the strike be notified again if it is back on, then stays quiet", () => {
      const lifted = planNotices(status(), { log: noticedEarlier({ activeOn: "2026-12-23" }), lift: lift(), now: NOW });
      const back = planNotices(ACTIVE, { log: lifted.log, now: NOW });
      expect(back.notices.map((n) => n.kind)).toEqual(["active"]);
      const later = lift("2026-12-23T13:00:00.000Z");
      expect(planNotices(status(), { log: back.log, lift: later, now: NOW }).notices).toEqual([]);
    });
  });
});

describe("isQuietHour", () => {
  it.each([
    ["2026-12-23T02:59:00Z", false],
    ["2026-12-23T03:00:00Z", true],
    ["2026-12-23T07:59:00Z", true],
    ["2026-12-23T08:00:00Z", false],
  ])("%s → %s", (instant, quiet) => {
    expect(isQuietHour(new Date(instant))).toBe(quiet);
  });
});

describe("composeMessage", () => {
  const notice = (extra: Partial<Notice>): Notice => ({
    kind: "active",
    sector: "subte",
    date: "2026-12-23",
    headline: "Titular",
    ...extra,
  });
  const compose = (...notices: Notice[]) => composeMessage(notices, NOW);

  it("names the strike when there is a single notice", () => {
    expect(compose(notice({}))).toEqual({ title: "Paro de subtes hoy", body: "Titular" });
    expect(compose(notice({ kind: "announced", sector: "banking", date: "2026-12-24" }))).toEqual({
      title: "Paro bancario anunciado para el jueves 24/12",
      body: "Titular",
    });
    expect(compose(notice({ kind: "lifted" })).title).toBe("Se levantó el paro de subtes");
    expect(compose(notice({ kind: "lifted", sector: "banking", date: "2026-12-24" })).title).toBe(
      "Se levantó el paro bancario del jueves 24/12"
    );
  });

  it("groups several notices into one message", () => {
    const message = compose(
      notice({}),
      notice({ sector: "tren" }),
      notice({ kind: "announced", sector: "banking", date: "2026-12-24" }),
      notice({ kind: "lifted", sector: "health" })
    );
    expect(message).toEqual({
      title: "Novedades sobre paros",
      body: "Paro hoy: Subtes y Trenes\nAnunciado: Bancarios (jueves 24/12)\nSe levantó: Salud",
    });
  });
});
