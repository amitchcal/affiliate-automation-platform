import { FACTS, factOf, type FactKey, type Platform } from "./platforms";

/**
 * Step 2's recommendation (AW-05). Each known fact carries a rating: 0 hard
 * for a beginner, 1 fair, 2 good. The score uses known facts only, so what is
 * unknown lowers the confidence instead of being guessed, and a platform with
 * too little known is never recommended.
 */
export const FACT_WEIGHTS: Record<FactKey, number> = {
  approval_difficulty: 30,
  commission: 15,
  cookie_period: 15,
  payout_india: 20,
  minimum_payout: 10,
  api_access: 10,
};
export const MINIMUM_CONFIDENCE = 60;

export interface PlatformScore {
  platform: Platform;
  /** 0 to 100 over the known facts. */
  score: number;
  /** How much of the weight is known, 0 to 100. */
  confidence: number;
  enough: boolean;
  good: FactKey[];
  hard: FactKey[];
  unknown: FactKey[];
}

export function scorePlatform(platform: Platform, country: string): PlatformScore {
  // Payment to India matters only to someone paid there.
  const relevant = (Object.keys(FACT_WEIGHTS) as FactKey[]).filter((key) => key !== "payout_india" || country === "IN");
  const rating = (key: FactKey) => {
    const fact = factOf(platform, key);
    return fact?.value && fact.rating !== null ? fact.rating : undefined;
  };
  const known = relevant.filter((key) => rating(key) !== undefined);
  const weight = (keys: FactKey[]) => keys.reduce((sum, key) => sum + FACT_WEIGHTS[key], 0);
  const confidence = Math.round((weight(known) / weight(relevant)) * 100);
  const points = known.reduce((sum, key) => sum + (FACT_WEIGHTS[key] * rating(key)!) / 2, 0);
  return {
    platform,
    score: known.length ? Math.round((points / weight(known)) * 100) : 0,
    confidence,
    enough: confidence >= MINIMUM_CONFIDENCE,
    good: known.filter((key) => rating(key) === 2),
    hard: known.filter((key) => rating(key) === 0),
    unknown: relevant.filter((key) => rating(key) === undefined),
  };
}

export interface Recommendation {
  best: PlatformScore | null;
  others: PlatformScore[];
}

export function recommend(platforms: Platform[], country: string): Recommendation {
  const scored = platforms
    .filter((platform) => platform.active && platform.suggested)
    .map((platform) => scorePlatform(platform, country))
    .sort((a, b) => Number(b.enough) - Number(a.enough) || b.score - a.score || a.platform.name.localeCompare(b.platform.name));
  const best = scored[0]?.enough ? scored[0] : null;
  return { best, others: scored.filter((item) => item !== best) };
}

// Only the first letter: "Payment to India" keeps its capital.
const list = (keys: FactKey[]) => keys.map((key) => FACTS[key][0].toLowerCase() + FACTS[key].slice(1)).join(", ");

/** Why a platform scores as it does, in plain sentences. */
export function reasons({ platform, good, hard, unknown }: PlatformScore): string[] {
  const lines: string[] = [];
  if (good.length) lines.push(`Good for a beginner on: ${list(good)}.`);
  if (hard.length) lines.push(`Harder for a beginner on: ${list(hard)}.`);
  if (unknown.length) lines.push(`Unknown: ${list(unknown)}. This lowers the confidence, not the score.`);
  if (platform.needs_live_site) lines.push("It wants a live website before it approves you, so your account step would move to after publishing.");
  return lines;
}
