import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { pickConfigRow, type ScoringConfigRow } from "@/core/scoring/scoring-config";
import { DEFAULT_SEARCH_CONFIG, type SearchConfig } from "./search-score";

/** The search weights in force: the brand's own, then the client's, then the platform's (C-08). */
export async function loadSearchConfig(supabase: SupabaseClient, clientId: string, brandId: string): Promise<SearchConfig & { own: boolean }> {
  const { data, error } = await supabase.from("scoring_configs").select("*").eq("profile", "search");
  if (error) throw new Error(`Could not load the scoring weights: ${error.message}`);
  const row = pickConfigRow((data ?? []) as ScoringConfigRow[], clientId, brandId) as unknown as
    | { brand_id: string | null; weights: SearchConfig["weights"]; scales: Partial<SearchConfig["scales"]>; minimum_score: number }
    | undefined;
  if (!row) return { ...DEFAULT_SEARCH_CONFIG, own: false };
  return { weights: row.weights, scales: { ...DEFAULT_SEARCH_CONFIG.scales, ...row.scales }, minimumScore: row.minimum_score, own: row.brand_id === brandId };
}
