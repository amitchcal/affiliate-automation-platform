import { CHECK_KEYS, FACTOR_KEYS, FACTORS, METRICS, type CheckKey, type CheckResult, type FactorKey, type MetricKey } from "./factors";

/**
 * The search-traffic score (AW-09). What is unknown is never scaled away: it
 * lowers the confidence, widens the range the score could end up in, and
 * below 60% nothing is recommended. A reason to reject beats any score.
 */
export interface SearchConfig {
  weights: Record<FactorKey, number>;
  scales: Record<MetricKey, { zero: number; full: number }>;
  minimumScore: number;
}

/** Mirrors the platform default in 0015. */
export const DEFAULT_SEARCH_CONFIG: SearchConfig = {
  weights: { demand: 20, commission: 20, refund: 15, ranking: 15, reputation: 10, trend: 10, terms: 5, support: 5 },
  scales: {
    gravity: { zero: 0, full: 50 }, monthly_searches: { zero: 0, full: 5000 }, payout: { zero: 0, full: 60 },
    refund_rate: { zero: 20, full: 0 }, strong_results: { zero: 10, full: 0 }, buyer_rating: { zero: 2.5, full: 4.5 },
    trend_change: { zero: -50, full: 50 }, cookie_days: { zero: 0, full: 60 }, recurring: { zero: 0, full: 1 }, support_items: { zero: 0, full: 4 },
  },
  minimumScore: 40,
};
export const MINIMUM_CONFIDENCE = 60;

export type Facts = Partial<Record<MetricKey, number>>;
export type Checks = Partial<Record<CheckKey, CheckResult>>;

export interface MetricScore {
  metric: MetricKey;
  weight: number;
  value?: number;
  /** 0 to 100, or undefined when Unknown. */
  score?: number;
  /** One line in plain English. */
  reason: string;
}

/**
 * rejected: a reason to reject was found. not_enough: under 60% known.
 * checks_open: worth it, but a rejection check is unanswered. weak: known, and
 * below the minimum. ready: can be approved.
 */
export type Verdict = "rejected" | "not_enough" | "checks_open" | "weak" | "ready";

export interface SearchScore {
  /** Over the known figures only. */
  score: number;
  /** Where the score ends up if every unknown turns out worst or best. */
  low: number;
  high: number;
  confidence: number;
  metrics: MetricScore[];
  found: CheckKey[];
  open: CheckKey[];
  verdict: Verdict;
}

function points(value: number, scale: { zero: number; full: number }): number {
  const share = (value - scale.zero) / (scale.full - scale.zero);
  return Math.round(Math.min(1, Math.max(0, share)) * 100);
}

function reasonFor(metric: MetricKey, value: number, score: number): string {
  const info = METRICS[metric];
  const phrase = score >= 65 ? info.good : score >= 35 ? info.fair : info.weak;
  return `${info.show(value)}: ${phrase}.`;
}

export function scoreForSearch(facts: Facts, checks: Checks, config: SearchConfig = DEFAULT_SEARCH_CONFIG): SearchScore {
  const metrics: MetricScore[] = FACTOR_KEYS.flatMap((factor) =>
    FACTORS[factor].metrics.map((metric): MetricScore => {
      const weight = config.weights[factor] / FACTORS[factor].metrics.length;
      const value = facts[metric];
      if (value === undefined) return { metric, weight, reason: "Unknown. It lowers the confidence and is not guessed." };
      const score = points(value, config.scales[metric]);
      return { metric, weight, value, score, reason: reasonFor(metric, value, score) };
    }),
  );
  const known = metrics.filter((item) => item.score !== undefined);
  const knownWeight = known.reduce((sum, item) => sum + item.weight, 0);
  const earned = known.reduce((sum, item) => sum + (item.score! * item.weight) / 100, 0);
  const found = CHECK_KEYS.filter((key) => checks[key] === "found");
  const open = CHECK_KEYS.filter((key) => (checks[key] ?? "unknown") === "unknown");
  const score = knownWeight ? Math.round((earned / knownWeight) * 100) : 0;
  const confidence = Math.round(knownWeight);

  const verdict: Verdict = found.length
    ? "rejected"
    : knownWeight < MINIMUM_CONFIDENCE
      ? "not_enough"
      : score < config.minimumScore
        ? "weak"
        : open.length
          ? "checks_open"
          : "ready";
  return { score, low: Math.round(earned), high: Math.round(earned + 100 - knownWeight), confidence, metrics, found, open, verdict };
}

export const VERDICTS: Record<Verdict, { label: string; tag: string }> = {
  ready: { label: "Ready to approve", tag: "paid" },
  checks_open: { label: "Checks to finish", tag: "needs_data" },
  not_enough: { label: "Not enough data", tag: "needs_data" },
  weak: { label: "Not recommended", tag: "reject" },
  rejected: { label: "Rejected", tag: "reject" },
};
const ORDER: Verdict[] = ["ready", "checks_open", "not_enough", "weak", "rejected"];

export function rank<T extends { result: SearchScore }>(items: T[]): T[] {
  return [...items].sort((a, b) => ORDER.indexOf(a.result.verdict) - ORDER.indexOf(b.result.verdict) || b.result.score - a.result.score);
}

/** The next figure to look for: the one that adds most, leaving those that are often impossible to find until last. */
export function nextToFind(result: SearchScore): MetricKey | undefined {
  return result.metrics
    .filter((item) => item.score === undefined)
    .sort((a, b) => Number(METRICS[a.metric].hard ?? false) - Number(METRICS[b.metric].hard ?? false) || b.weight - a.weight)[0]?.metric;
}

/** The sentence stored with an approval. */
export function explainSearch(result: SearchScore): string {
  const known = result.metrics.filter((item) => item.score !== undefined).sort((a, b) => b.weight - a.weight);
  const phrases = (list: MetricScore[], kind: "good" | "weak") => list.slice(0, 2).map((item) => METRICS[item.metric][kind]).join(" and ");
  const strong = phrases(known.filter((item) => item.score! >= 65), "good");
  const weak = phrases(known.filter((item) => item.score! < 35), "weak");
  const body = strong && weak ? `${strong}, but ${weak}` : strong || weak;
  return `Scores ${result.score} out of 100 for search traffic, on ${result.confidence}% of the information.${body ? ` ${body[0].toUpperCase()}${body.slice(1)}.` : ""}`;
}
