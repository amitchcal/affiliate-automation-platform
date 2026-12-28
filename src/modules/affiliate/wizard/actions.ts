"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { DraftResult } from "@/core/wizard/AutoSaveForm";
import { loadSteps } from "@/core/wizard/store";
import { MODE_LABELS } from "@/core/wizard/wizard";
import { createClient } from "@/core/supabase/server";
import { requireAffiliate } from "@/modules/affiliate/guard";
import { isAccountStatus, isRejectionReason, publicNameProblem } from "@/modules/affiliate/platforms/account";
import { checkConnection } from "@/modules/affiliate/results/clickbank";
import { profileProblems, readProfile } from "./profile";
import { saveStep } from "./save";
import { AFFILIATE_STEPS } from "./steps";

/**
 * The launch wizard's saves (AW-01 to AW-06). Each reads only its own fields,
 * so nothing private that a request might send is ever stored.
 */

const path = (brandId: string, step = "") => `/brands/${brandId}/wizard${step ? `/${step}` : ""}`;

function go(to: string, kind?: "notice" | "error", message?: string): never {
  redirect(kind ? `${to}?${kind}=${encodeURIComponent(message ?? "")}` : to);
}

async function open(formData: FormData) {
  const brandId = String(formData.get("brand_id") ?? "");
  const supabase = await createClient();
  await requireAffiliate(supabase, brandId);
  return { brandId, supabase };
}

/** AW-02: saves Step 1 as it is typed. A finished step stays finished while its answers are still complete. */
export async function saveProfileDraft(formData: FormData): Promise<DraftResult> {
  const { brandId, supabase } = await open(formData);
  const answers = readProfile(formData);
  const wasDone = (await loadSteps(supabase, brandId)).some((row) => row.step_key === "profile" && row.status === "done");
  const status = wasDone && profileProblems(answers).length === 0 ? "done" : "in_progress";
  const refusal = await saveStep(supabase, brandId, "profile", { answers, status, mode: "auto" });
  return refusal ? { ok: false, message: refusal } : { ok: true, message: "All answers saved." };
}

/** AW-04: finishes Step 1. */
export async function finishProfile(formData: FormData) {
  const { brandId, supabase } = await open(formData);
  const answers = readProfile(formData);
  const problems = profileProblems(answers);
  const refusal = await saveStep(supabase, brandId, "profile", { answers, status: problems.length ? "in_progress" : "done", mode: "auto" });
  if (refusal) go(path(brandId, "profile"), "error", refusal);
  if (problems.length) go(path(brandId, "profile"), "error", `Your answers are saved. To continue: ${problems.join("; ")}.`);
  if (answers.market !== "OTHER") {
    const { error } = await supabase.from("brands").update({ target_country: answers.market }).eq("id", brandId);
    if (error) go(path(brandId, "profile"), "error", "Your answers are saved, but the brand's audience country was not. Press Save and continue again.");
  }
  revalidatePath(path(brandId), "layout");
  go(path(brandId, "platform"), "notice", "Profile saved.");
}

/** AW-03: moves a step to another mode it offers. The answers are not touched. */
export async function switchMode(formData: FormData) {
  const { brandId, supabase } = await open(formData);
  const step = AFFILIATE_STEPS.find((candidate) => candidate.key === formData.get("step") && !candidate.comingLater);
  const mode = step?.modes.find((candidate) => candidate === formData.get("mode"));
  if (!step || !mode) go(path(brandId), "error", "That step cannot run in that mode.");
  const refusal = await saveStep(supabase, brandId, step!.key, { mode });
  revalidatePath(path(brandId), "layout");
  if (refusal) go(path(brandId, step!.key), "error", refusal);
  go(path(brandId, step!.key), "notice", mode === step!.modes[0] ? `Back to ${MODE_LABELS[mode!].label}. Your answers are kept.` : "Follow the instructions below. Your answers are kept.");
}

/** AW-05: the person's choice of platform, whether or not it was the recommended one. */
export async function choosePlatform(formData: FormData) {
  const { brandId, supabase } = await open(formData);
  const { data: platform } = await supabase
    .from("aff_platforms")
    .select("id, name, needs_live_site")
    .eq("id", String(formData.get("platform_id") ?? ""))
    .eq("active", true)
    .maybeSingle();
  if (!platform) go(path(brandId, "platform"), "error", "Choose a platform first.");
  const hasAccount = formData.get("has_account") === "yes" ? "yes" : "no";

  const refusal = await saveStep(supabase, brandId, "platform", {
    status: "done",
    answers: { platform_id: platform!.id, has_account: hasAccount },
  });
  if (refusal) go(path(brandId, "platform"), "error", refusal);

  // Step 3 belongs to the chosen platform: done only if that account is already approved.
  const { data: account } = await supabase
    .from("aff_platform_accounts")
    .select("status")
    .eq("brand_id", brandId)
    .eq("platform_id", platform!.id)
    .maybeSingle();
  const accountRefusal = await saveStep(supabase, brandId, "account", {
    status: account?.status === "approved" ? "done" : "in_progress",
    answers: {},
    last_error: null,
  });
  if (accountRefusal) go(path(brandId, "platform"), "error", accountRefusal);

  revalidatePath(path(brandId), "layout");
  if (platform!.needs_live_site && hasAccount === "no") {
    go(`${path(brandId)}?all=1&notice=${encodeURIComponent(`${platform!.name} chosen. It wants a live website first, so your account step now comes after Publish.`)}`);
  }
  go(path(brandId, "account"), "notice", `${platform!.name} chosen.`);
}

/** AW-06: how far the application has got. Finishes Step 3 when the account is approved. */
export async function saveAccount(formData: FormData) {
  const { brandId, supabase } = await open(formData);
  const here = path(brandId, "account");
  const status = formData.get("status");
  if (!isAccountStatus(status)) go(here, "error", "Choose the status of your account.");
  const publicName = String(formData.get("public_name") ?? "").trim();
  const problem = publicNameProblem(publicName);
  // The value itself is never repeated: it may be private.
  if (problem) go(here, "error", `Not saved. ${problem}`);
  const reason = formData.get("rejection_reason");

  const [{ data: brand }, steps] = await Promise.all([
    supabase.from("brands").select("client_id").eq("id", brandId).maybeSingle(),
    loadSteps(supabase, brandId),
  ]);
  const platformId = steps.find((row) => row.step_key === "platform")?.answers.platform_id;
  if (!brand || !platformId) go(path(brandId, "platform"), "error", "Choose a platform first.");

  const { data, error } = await supabase
    .from("aff_platform_accounts")
    .upsert({
      brand_id: brandId,
      client_id: brand!.client_id,
      platform_id: platformId,
      status,
      public_name: publicName || null,
      rejection_reason: status === "rejected" && isRejectionReason(reason) ? reason : null,
    }, { onConflict: "brand_id,platform_id" })
    .select("status");
  if (error || !data?.length) go(here, "error", "The status was not saved. Only the owner and operators can change it.");
  const refusal = await saveStep(supabase, brandId, "account", { status: status === "approved" ? "done" : "in_progress" });
  if (refusal) go(here, "error", refusal);

  revalidatePath(path(brandId), "layout");
  go(here, "notice", status === "approved" ? "Account approved. This step is done." : "Status saved.");
}

/** AW-03: the AUTO part of Step 3. A failure is recorded, and the screen turns to instructions. */
export async function testConnection(formData: FormData) {
  const { brandId, supabase } = await open(formData);
  const { data: brand } = await supabase.from("brands").select("client_id").eq("id", brandId).maybeSingle();
  if (!brand) go(path(brandId, "account"), "error", "That brand was not found.");
  const failure = await checkConnection(supabase, brand!.client_id as string);
  const refusal = await saveStep(supabase, brandId, "account", {
    answers: { connection: failure ? "failed" : "ok", checked_at: new Date().toISOString() },
    last_error: failure,
  });
  revalidatePath(path(brandId), "layout");
  if (refusal) go(path(brandId, "account"), "error", refusal);
  go(path(brandId, "account"), failure ? "error" : "notice", failure ?? "Connected. ClickBank answered, so sales reports can be fetched automatically.");
}
