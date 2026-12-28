import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ComparisonProduct } from "./comparison";
import type { CheckKey, CheckResult, MetricKey } from "./factors";
import { scoreForSearch, type Checks, type Facts, type SearchConfig, type SearchScore } from "./search-score";

export interface FactRow {
  metric: MetricKey;
  value: number | null;
  source_url: string | null;
  checked_on: string | null;
}
export interface CheckRow {
  check_key: CheckKey;
  result: CheckResult;
  source_url: string | null;
  checked_on: string | null;
}
export interface CandidateRow {
  id: string;
  name: string;
  status: "draft" | "scored" | "approved" | "rejected" | "retired";
  seller_ref: string | null;
  sales_page_url: string | null;
  aff_facts: FactRow[];
  aff_offer_checks: CheckRow[];
}

/** The wizard's candidates: every product of the brand that has the rejection checks, except removed ones. */
export async function loadCandidates(supabase: SupabaseClient, brandId: string): Promise<CandidateRow[]> {
  const { data, error } = await supabase
    .from("offers")
    .select(
      "id, name, status, seller_ref, sales_page_url, " +
        "aff_facts!aff_facts_offer_client_match(metric, value, source_url, checked_on), " +
        "aff_offer_checks!aff_offer_checks_offer_client_match!inner(check_key, result, source_url, checked_on)",
    )
    .eq("brand_id", brandId)
    .neq("status", "retired")
    .order("name");
  if (error) throw new Error(`The candidate products could not be loaded: ${error.message}`);
  return (data ?? []) as unknown as CandidateRow[];
}

export function scoreCandidate(row: CandidateRow, config: SearchConfig): SearchScore {
  const facts: Facts = {};
  for (const fact of row.aff_facts) if (fact.value !== null) facts[fact.metric] = Number(fact.value);
  const checks: Checks = Object.fromEntries(row.aff_offer_checks.map((check) => [check.check_key, check.result]));
  return scoreForSearch(facts, checks, config);
}

export async function loadComparison(supabase: SupabaseClient, offerId: string): Promise<ComparisonProduct[]> {
  const { data, error } = await supabase
    .from("aff_comparison_products")
    .select("id, name, position, website_url, aff_comparison_facts!aff_comparison_fact_client_match(criterion, value, source_url, checked_on, confirmed)")
    .eq("offer_id", offerId)
    .order("position");
  if (error) throw new Error(`The comparison could not be loaded: ${error.message}`);
  return (data ?? []) as unknown as ComparisonProduct[];
}
