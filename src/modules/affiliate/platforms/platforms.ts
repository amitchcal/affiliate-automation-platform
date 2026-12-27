/**
 * Affiliate platforms as data (AW-05 to AW-07): the shapes of the rows in
 * aff_platforms and its tables, and the words shown for them. A platform is
 * described, not coded; only a capability in AUTO mode has code behind it.
 */
import type { StepMode } from "@/core/wizard/wizard";

export const FACTS = {
  approval_difficulty: "How hard it is to get approved",
  commission: "Commission",
  cookie_period: "Cookie period",
  payout_india: "Payment to India",
  minimum_payout: "Minimum payment",
  api_access: "Automatic connection",
} as const;
export type FactKey = keyof typeof FACTS;
export const FACT_KEYS = Object.keys(FACTS) as FactKey[];

export const RULE_AREAS = {
  domain: "Domain name",
  trademark: "Brand names and logos",
  image: "Images",
  price: "Prices",
  disclosure: "Disclosure",
  email: "Email",
  paid_ads: "Paid advertisements",
} as const;
export type RuleArea = keyof typeof RULE_AREAS;
export const RULE_KEYS = Object.keys(RULE_AREAS) as RuleArea[];

export const CAPABILITIES = {
  search_products: "Search for products",
  get_details: "Get product details",
  create_link: "Create an affiliate link",
  fetch_reports: "Fetch sales reports",
} as const;

export interface PlatformFact {
  fact: FactKey;
  value: string | null;
  rating: number | null;
  source_url: string | null;
  checked_on: string | null;
  note: string | null;
}
export interface PlatformRule {
  area: RuleArea;
  rule: string | null;
  source_url: string | null;
  last_checked: string | null;
}
export interface GuideStep {
  position: number;
  instruction: string;
  link: string | null;
  expect: string | null;
  common_error: string | null;
}
export interface Platform {
  id: string;
  key: string;
  name: string;
  adapter: "clickbank" | "amazon" | "manual";
  website_url: string | null;
  account_name_label: string;
  needs_live_site: boolean | null;
  suggested: boolean;
  active: boolean;
  aff_platform_facts: PlatformFact[];
  aff_platform_rules: PlatformRule[];
  aff_platform_capabilities: { capability: keyof typeof CAPABILITIES; mode: StepMode; note: string | null }[];
  aff_platform_guide: GuideStep[];
}

export const PLATFORM_COLUMNS =
  "id, key, name, adapter, website_url, account_name_label, needs_live_site, suggested, active, " +
  "aff_platform_facts(fact, value, rating, source_url, checked_on, note), aff_platform_rules(area, rule, source_url, last_checked), " +
  "aff_platform_capabilities(capability, mode, note), aff_platform_guide(position, instruction, link, expect, common_error)";

export const factOf = (platform: Platform, key: FactKey) => platform.aff_platform_facts.find((fact) => fact.fact === key);

/** The refusals of save_platform (0014), in words a person can act on. */
export function platformRefusal(message: string | undefined): string {
  if (message?.includes("platform_not_allowed")) return "Only the owner can add or change a platform.";
  if (message?.includes("platform_exists")) return "A platform with that name already exists. Open it from the list instead.";
  if (message?.includes("platform_not_found")) return "That platform no longer exists.";
  return "The platform was not saved. Check the form and try again.";
}
