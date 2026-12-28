/**
 * What the search-traffic score looks at (AW-09). Eight factors carry the
 * owner's weights; a factor with two figures splits its weight between them.
 */
export const FACTORS = {
  demand: { label: "Demand and sales popularity", metrics: ["gravity", "monthly_searches"] },
  commission: { label: "Commission per sale", metrics: ["payout"] },
  refund: { label: "Refund rate", metrics: ["refund_rate"] },
  ranking: { label: "Ease of ranking", metrics: ["strong_results"] },
  reputation: { label: "Buyer ratings and reputation", metrics: ["buyer_rating"] },
  trend: { label: "Search trend over 12 months", metrics: ["trend_change"] },
  terms: { label: "Cookie period and repeat commission", metrics: ["cookie_days", "recurring"] },
  support: { label: "Seller's help for affiliates", metrics: ["support_items"] },
} as const;
export type FactorKey = keyof typeof FACTORS;
export const FACTOR_KEYS = Object.keys(FACTORS) as FactorKey[];
export type MetricKey = (typeof FACTORS)[FactorKey]["metrics"][number];

export interface MetricInfo {
  label: string;
  /** How the value is written, for example "$45.00". */
  show: (value: number) => string;
  min: number;
  max: number;
  step: number;
  /** How a beginner finds it, free where possible. */
  find: string;
  link?: string;
  /** Often cannot be found free of charge, so it is suggested last. */
  hard?: true;
  good: string;
  fair: string;
  weak: string;
}

const plain = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 2 });

export const METRICS: Record<MetricKey, MetricInfo> = {
  gravity: {
    label: "ClickBank gravity", show: plain, min: 0, max: 5000, step: 0.01,
    find: "Shown on the product's listing in the ClickBank marketplace. For another network, leave it Unknown.",
    link: "https://support.clickbank.com/en/articles/10535274",
    good: "many affiliates are making sales now", fair: "some affiliates are making sales", weak: "few affiliates are making sales",
  },
  monthly_searches: {
    label: "Searches each month", hard: true, show: plain, min: 0, max: 100_000_000, step: 1,
    find: "In Google Ads, open Tools, Planning, Keyword Planner, then Get search volume. Enter the product name and \"product name review\", choose your readers' country, and add the two. Google asks for billing details before it opens this tool; if you do not want to give them, leave this Unknown.",
    link: "https://support.google.com/google-ads/answer/7337243",
    good: "plenty of people search for it", fair: "a moderate number of people search for it", weak: "few people search for it",
  },
  payout: {
    label: "Average commission per sale (US$)", show: (v) => `$${v.toFixed(2)}`, min: 0, max: 100_000, step: 0.01,
    find: "In the ClickBank marketplace this is Avg $/Conversion. It includes later payments, so the first sale may pay less.",
    link: "https://support.clickbank.com/en/articles/10535274",
    good: "each sale pays well", fair: "each sale pays a fair amount", weak: "each sale pays little",
  },
  refund_rate: {
    label: "Refund rate (%)", hard: true, show: (v) => `${plain(v)}%`, min: 0, max: 100, step: 0.1,
    find: "Look on the seller's affiliate page, or ask the seller's affiliate manager. It is rarely published. Do not guess: leave it Unknown if nobody confirms it.",
    good: "few buyers ask for their money back", fair: "some buyers ask for their money back", weak: "many buyers ask for their money back",
  },
  strong_results: {
    label: "Strong sites in the first 10 results (0 to 10)", show: (v) => `${plain(v)} of 10`, min: 0, max: 10, step: 1,
    find: "In a private window, search Google for \"product name review\". Count how many of the first 10 results are the seller, YouTube, Reddit, Trustpilot, Amazon or a well-known publisher. Paste the address of that results page as the source.",
    good: "small sites can reach the first page", fair: "the first page is partly held by strong sites", weak: "strong sites hold the first page",
  },
  buyer_rating: {
    label: "Buyer rating (out of 5)", show: (v) => `${plain(v)} out of 5`, min: 0, max: 5, step: 0.1,
    find: "Use an independent review site such as Trustpilot, not the seller's own page. If there are fewer than about 20 reviews, leave it Unknown.",
    link: "https://www.trustpilot.com",
    good: "buyers rate it well", fair: "buyers are divided", weak: "buyers rate it poorly",
  },
  trend_change: {
    label: "Change in search interest over 12 months (%)", show: (v) => `${v > 0 ? "+" : ""}${plain(v)}%`, min: -100, max: 10_000, step: 1,
    find: "In Google Trends, search the product name for your readers' country over the past 12 months. Compare the last three months with the first three: from 40 to 60 is +50. If the line stays at 0, leave it Unknown.",
    link: "https://trends.google.com/trends/",
    good: "interest is growing", fair: "interest is steady", weak: "interest is falling",
  },
  cookie_days: {
    label: "Cookie period (days)", show: (v) => `${plain(v)} days`, min: 0, max: 3650, step: 1,
    find: "Use the platform's figure from Step 2, unless the seller states its own.",
    good: "you are credited for a long time after a click", fair: "you are credited for some weeks after a click", weak: "you are credited only briefly after a click",
  },
  recurring: {
    label: "Pays again on repeat payments?", show: (v) => (v ? "Yes" : "No"), min: 0, max: 1, step: 1,
    find: "The marketplace listing or the seller's affiliate page says whether later payments earn commission.",
    good: "one sale can pay more than once", fair: "", weak: "each sale pays once",
  },
  support_items: {
    label: "Help offered to affiliates (0 to 4)", show: (v) => `${plain(v)} of 4`, min: 0, max: 4, step: 1,
    find: "Open the seller's affiliate page. Give one point each for: images you may use, written promotion rules, ready-made text or keyword lists, and a named contact.",
    good: "the seller supports its affiliates well", fair: "the seller gives affiliates some help", weak: "the seller gives affiliates little help",
  },
};
export const METRIC_KEYS = Object.keys(METRICS) as MetricKey[];

/** Reasons to reject a product whatever its score. */
export const CHECKS = {
  bans_traffic: {
    label: "The seller's terms ban a review site or search traffic",
    find: "Read the seller's affiliate page and terms. Look for limits on review sites, search, brand names and content.",
  },
  unproven_claims: {
    label: "It makes health or income claims it does not prove",
    find: "Read the sales page. Promises of cures, fast weight loss or guaranteed earnings without published evidence count.",
  },
  counterfeit: {
    label: "It is counterfeit, or uses someone else's brand",
    find: "Check that the seller owns the product name and that the product is not a copy of a known brand.",
  },
  complaints: {
    label: "The seller has a pattern of serious complaints",
    find: "Search the seller's name with \"complaints\" and \"refund\". Repeated reports of refused refunds or unexpected charges count. One unhappy buyer does not.",
  },
} as const;
export type CheckKey = keyof typeof CHECKS;
export const CHECK_KEYS = Object.keys(CHECKS) as CheckKey[];
export type CheckResult = "unknown" | "clear" | "found";
