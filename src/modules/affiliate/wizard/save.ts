import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { saveStep as save, type StepChange } from "@/core/wizard/store";
import { AFFILIATE_STEPS } from "./steps";

/** Saves part of an affiliate step. A step saved for the first time starts in the highest mode it offers (AW-03). */
export function saveStep(supabase: SupabaseClient, brandId: string, stepKey: string, change: StepChange): Promise<string | null> {
  const step = AFFILIATE_STEPS.find((candidate) => candidate.key === stepKey);
  return save(supabase, brandId, stepKey, change, step?.modes[0] ?? "guided");
}
