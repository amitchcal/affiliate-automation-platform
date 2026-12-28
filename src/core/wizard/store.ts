import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { StepMode, StepRow } from "./wizard";

/**
 * Reads and writes wizard_steps with the signed-in person's own access (AW-02):
 * the database decides who may read (the client's members) and write (the
 * owner and operators).
 */

export const SAVE_REFUSED = "Not saved. Only the owner and operators can change the launch wizard.";

export async function loadSteps(supabase: SupabaseClient, brandId: string): Promise<StepRow[]> {
  const { data, error } = await supabase
    .from("wizard_steps")
    .select("step_key, status, mode, answers, last_error, updated_at")
    .eq("brand_id", brandId);
  if (error) throw new Error(`The wizard's saved answers could not be loaded: ${error.message}`);
  return (data ?? []) as StepRow[];
}

export interface StepChange {
  status?: StepRow["status"];
  mode?: StepMode;
  answers?: Record<string, unknown>;
  last_error?: string | null;
}

/** Saves the given parts of a step and leaves its other parts alone. Returns a refusal, or null. */
export async function saveStep(
  supabase: SupabaseClient,
  brandId: string,
  stepKey: string,
  change: StepChange,
  /** The step's highest mode, for its first save. Without it a new step would start in the database's default, GUIDED. */
  firstMode: StepMode,
): Promise<string | null> {
  // The client is read from the brand, never taken from the request.
  const { data: brand } = await supabase.from("brands").select("client_id").eq("id", brandId).maybeSingle();
  if (!brand) return "That brand was not found.";
  const { data: saved } = await supabase.from("wizard_steps").select("step_key").eq("brand_id", brandId).eq("step_key", stepKey).maybeSingle();
  const start = saved ? {} : { mode: firstMode };
  const { data, error } = await supabase
    .from("wizard_steps")
    .upsert({ brand_id: brandId, client_id: brand.client_id, step_key: stepKey, ...start, ...change }, { onConflict: "brand_id,step_key" })
    .select("step_key");
  if (error?.code === "42501" || (!error && data?.length === 0)) return SAVE_REFUSED;
  if (error) {
    console.error("[wizard] save failed", { step: stepKey, code: error.code });
    return "Not saved. Check your connection and try again.";
  }
  return null;
}
