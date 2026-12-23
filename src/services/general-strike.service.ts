import { unstable_cache } from "next/cache";
import { redis } from "@/lib/redis";
import { isTodayInBuenosAires } from "@/lib/time";
import type { GeneralStrike } from "@/types/strike";
import { STATUSES_CACHE_TAG } from "./sector.service";

const KEY = "strike:v1:general";
const TTL_SECONDS = 48 * 60 * 60;

/** Shares the tag of the sector statuses: every run refreshes both. */
const readFromRedis = unstable_cache(
  async (): Promise<GeneralStrike | null> => redis.get<GeneralStrike>(KEY),
  ["general-strike"],
  { revalidate: 60, tags: [STATUSES_CACHE_TAG] }
);

export const GeneralStrikeService = {
  /** Today's state, or undefined when there is none: yesterday's says nothing about today. */
  async getFresh(now: Date = new Date()): Promise<GeneralStrike | undefined> {
    try {
      const strike = await readFromRedis();
      return strike && isTodayInBuenosAires(strike.lastUpdate, now) ? strike : undefined;
    } catch (error) {
      console.error("[GeneralStrikeService] Could not read the general strike:", error);
      return undefined;
    }
  },

  /** The state last written, read straight from Redis (no cache). */
  async get(): Promise<GeneralStrike | null> {
    return redis.get<GeneralStrike>(KEY);
  },

  async update(strike: GeneralStrike): Promise<void> {
    await redis.set(KEY, strike, { ex: TTL_SECONDS });
  },
};
