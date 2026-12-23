import { describe, expect, it } from "vitest";
import { keepTodaysStrike } from "@/lib/strike-day";
import { SectorStatus } from "@/types/strike";

const NOW = new Date("2026-12-04T18:00:00Z"); // 15:00 in Buenos Aires

const status = (overrides: Partial<SectorStatus>): SectorStatus => ({
  id: "justice",
  isStrikeActive: false,
  affectedLines: [],
  lastUpdate: NOW.toISOString(),
  ...overrides,
});

const morningStrike = status({
  isStrikeActive: true,
  headline: "Hoy hay paro nacional de trabajadores judiciales",
  lastUpdate: "2026-12-04T12:00:00Z",
});

describe("keepTodaysStrike", () => {
  it("keeps the hours read earlier until an article gives other ones", () => {
    const hours = { from: 600, to: 840 };
    const previous: SectorStatus = { ...morningStrike, hours };
    const run = { lifted: false, now: NOW };
    expect(keepTodaysStrike(previous, status({ isStrikeActive: true }), run).hours).toEqual(hours);
    expect(keepTodaysStrike(previous, status({ isStrikeActive: true, hours: { from: 600, to: 900 } }), run).hours?.to).toBe(900);
  });

  it("keeps a strike detected earlier today when the run finds nothing", () => {
    const current = status({});

    expect(keepTodaysStrike(morningStrike, current, { lifted: false, now: NOW })).toEqual({
      ...morningStrike,
      lastUpdate: current.lastUpdate,
    });
  });

  it("keeps the source of a strike detected earlier today next to its headline", () => {
    const earlier = { ...morningStrike, sourceUrl: "https://example.com/paro-judicial" };

    const kept = keepTodaysStrike(earlier, status({}), { lifted: false, now: NOW });

    expect(kept.headline).toBe(earlier.headline);
    expect(kept.sourceUrl).toBe("https://example.com/paro-judicial");
  });

  it("drops the strike when the run finds it was lifted", () => {
    const current = status({});

    expect(keepTodaysStrike(morningStrike, current, { lifted: true, now: NOW })).toEqual(current);
  });

  it("drops a strike detected on a previous day", () => {
    const yesterday = { ...morningStrike, lastUpdate: "2026-12-03T23:30:00Z" };
    const current = status({});

    expect(keepTodaysStrike(yesterday, current, { lifted: false, now: NOW })).toEqual(current);
  });

  it("uses the current run when there is no previous status", () => {
    const current = status({});

    expect(keepTodaysStrike(null, current, { lifted: false, now: NOW })).toEqual(current);
  });

  it("keeps the affected items found earlier today when the strike is still active", () => {
    const earlier = status({
      id: "colectivo",
      isStrikeActive: true,
      affectedLines: ["60", "152"],
      headline: "Paro de colectivos hoy",
      lastUpdate: "2026-12-04T12:00:00Z",
    });
    const current = status({
      id: "colectivo",
      isStrikeActive: true,
      affectedLines: ["152", "29"],
      headline: "Sigue el paro de colectivos",
    });

    expect(keepTodaysStrike(earlier, current, { lifted: false, now: NOW })).toEqual({
      ...current,
      affectedLines: ["152", "29", "60"],
    });
  });

  it("does not add items from a strike detected on a previous day", () => {
    const yesterday = status({
      id: "colectivo",
      isStrikeActive: true,
      affectedLines: ["60"],
      lastUpdate: "2026-12-03T23:30:00Z",
    });
    const current = status({ id: "colectivo", isStrikeActive: true, affectedLines: ["29"] });

    expect(keepTodaysStrike(yesterday, current, { lifted: false, now: NOW })).toEqual(current);
  });
});

describe("keepTodaysStrike with announced strikes", () => {
  // NOW is Friday 04/12/2026.
  const announcement = (date: string) => ({
    date,
    headline: `Paro judicial el ${date}`,
    url: `https://example.com/${date}`,
  });

  it("keeps an earlier announcement this run no longer finds while its day is ahead", () => {
    const previous = status({ announced: announcement("2026-12-09"), lastUpdate: "2026-12-02T12:00:00Z" });
    const current = status({});

    expect(keepTodaysStrike(previous, current, { lifted: false, now: NOW })).toEqual({
      ...current,
      announced: announcement("2026-12-09"),
    });
  });

  it("drops an earlier announcement once its day arrives", () => {
    const previous = status({ announced: announcement("2026-12-04"), lastUpdate: "2026-12-02T12:00:00Z" });
    const current = status({});

    expect(keepTodaysStrike(previous, current, { lifted: false, now: NOW })).toEqual(current);
  });

  it("drops an earlier announcement when this run finds the strike was lifted", () => {
    const previous = status({ announced: announcement("2026-12-09"), lastUpdate: "2026-12-02T12:00:00Z" });
    const current = status({});

    expect(keepTodaysStrike(previous, current, { lifted: true, now: NOW })).toEqual(current);
  });

  it("uses this run's announcement over an earlier one", () => {
    const previous = status({ announced: announcement("2026-12-09"), lastUpdate: "2026-12-02T12:00:00Z" });
    const current = status({ announced: announcement("2026-12-07") });

    expect(keepTodaysStrike(previous, current, { lifted: false, now: NOW })).toEqual(current);
  });

  it("keeps this run's announcement while keeping today's strike", () => {
    const current = status({ announced: announcement("2026-12-09") });

    expect(keepTodaysStrike(morningStrike, current, { lifted: false, now: NOW })).toEqual({
      ...morningStrike,
      lastUpdate: current.lastUpdate,
      announced: announcement("2026-12-09"),
    });
  });
});
