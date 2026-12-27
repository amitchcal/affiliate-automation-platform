import "server-only";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/core/supabase/server";
import { loadSteps } from "@/core/wizard/store";
import { progress, resumeAt, type StepProgress, type StepRow } from "@/core/wizard/wizard";
import { PLATFORM_COLUMNS, type Platform } from "@/modules/affiliate/platforms/platforms";
import { stepsFor } from "./steps";

export const wizardPath = (brandId: string) => `/brands/${brandId}/wizard`;

/** Everything a wizard screen needs: the brand, the platforms, and where this brand has got to. */
export async function loadWizard(brandId: string) {
  const supabase = await createClient();
  const [{ data: brand }, rows, { data: platformRows, error }] = await Promise.all([
    supabase.from("brands").select("id, client_id, name").eq("id", brandId).maybeSingle(),
    loadSteps(supabase, brandId),
    supabase.from("aff_platforms").select(PLATFORM_COLUMNS).order("name"),
  ]);
  if (!brand) notFound();
  if (error) throw new Error(`The affiliate platforms could not be loaded: ${error.message}`);
  const platforms = (platformRows ?? []) as unknown as Platform[];

  const answers = (key: string) => rows.find((row) => row.step_key === key)?.answers ?? {};
  const chosen = platforms.find((platform) => platform.id === answers("platform").platform_id);
  const hasAccount = answers("platform").has_account === "yes";
  const list = progress(stepsFor(chosen ? { needsLiveSite: chosen.needs_live_site, hasAccount } : null), rows);
  return { supabase, brand, rows, platforms, chosen, hasAccount, list, answers };
}

/** This step, or back to the wizard with the reason when it cannot be opened yet. */
export function openStep(brandId: string, list: StepProgress[], rows: StepRow[], key: string) {
  const item = list.find((candidate) => candidate.step.key === key);
  if (!item) notFound();
  if (item.state === "locked" || item.state === "later") {
    const why = item.state === "later" ? "That step is not built yet." : `Finish ${item.waitingFor.join(" and ")} first.`;
    redirect(`${wizardPath(brandId)}?all=1&error=${encodeURIComponent(why)}`);
  }
  return { item, row: rows.find((row) => row.step_key === key), next: resumeAt(list.filter((other) => other !== item)) };
}
