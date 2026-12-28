"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormResult } from "@/core/components/KeepForm";
import { createClient } from "@/core/supabase/server";
import { loadSteps } from "@/core/wizard/store";
import { requireAffiliate } from "@/modules/affiliate/guard";
import { saveStep } from "@/modules/affiliate/wizard/save";
import { parseCandidates, readCandidate } from "./candidates";
import { comparisonProblems, parseComparison } from "./comparison";
import { CHECKS, METRICS } from "./factors";
import { readChecks, readComparisonProduct, readFacts, readWeights, sourceProblem } from "./forms";
import { loadCandidates, loadComparison, scoreCandidate } from "./load";
import { parseNiches } from "./niches";
import { refusalText } from "./refusals";
import { loadSearchConfig } from "./search-config";
import { explainSearch, nextToFind } from "./search-score";
import { isHttps } from "./table";

/**
 * The saves of Steps 4 to 6 (AW-08 to AW-10). The database decides who may
 * save and refuses an approval that a rejection check stands against; these
 * actions read the forms and explain.
 */

const MINIMUM_CANDIDATES = 3;
const today = () => new Date().toISOString().slice(0, 10);
const refuse = (...problems: string[]): FormResult => ({ problems });
const text = (formData: FormData, name: string) => String(formData.get(name) ?? "").trim();

async function open(formData: FormData) {
  const brandId = text(formData, "brand_id");
  const supabase = await createClient();
  await requireAffiliate(supabase, brandId);
  const steps = await loadSteps(supabase, brandId);
  const answers = (key: string) => steps.find((row) => row.step_key === key)?.answers ?? {};
  const isDone = (key: string) => steps.some((row) => row.step_key === key && row.status === "done");
  return { brandId, supabase, answers, isDone };
}
type Opened = Awaited<ReturnType<typeof open>>;

function go(brandId: string, step: string, kind: "notice" | "error", message: string): never {
  revalidatePath(`/brands/${brandId}`, "layout");
  redirect(`/brands/${brandId}/wizard${step ? `/${step}` : ""}?${kind}=${encodeURIComponent(message)}`);
}

/** The offer named in the form, only if it is one of this brand's candidates. */
async function candidate({ supabase, brandId }: Opened, formData: FormData) {
  const row = (await loadCandidates(supabase, brandId)).find((item) => item.id === text(formData, "offer_id"));
  if (!row) go(brandId, "scoring", "error", "That product is not in this brand's list.");
  return row!;
}

// ---------------------------------------------------------------- Step 4

/** AW-08: keeps the niche ideas pasted from the owner's assistant. */
export async function saveNicheIdeas(_: FormResult, formData: FormData): Promise<FormResult> {
  const { brandId, supabase, answers } = await open(formData);
  const ideas = parseNiches(text(formData, "ideas"));
  if (!ideas.length) return refuse("No niches were found. Paste the table, one niche on each line.");
  const refusal = await saveStep(supabase, brandId, "discovery", { answers: { ...answers("discovery"), ideas } });
  if (refusal) return refuse(refusal);
  return go(brandId, "discovery", "notice", `${ideas.length} niche ideas saved. Choose one below, or type your own.`);
}

export async function saveNiche(_: FormResult, formData: FormData): Promise<FormResult> {
  const { brandId, supabase, answers } = await open(formData);
  const niche = (text(formData, "niche") || text(formData, "idea")).replace(/\s+/g, " ");
  if (niche.length < 3 || niche.length > 80) return refuse("Choose a niche, or type one of 3 to 80 characters.");
  const refusal = await saveStep(supabase, brandId, "discovery", { answers: { ...answers("discovery"), niche } });
  if (refusal) return refuse(refusal);
  const { error } = await supabase.from("brands").update({ niche }).eq("id", brandId);
  if (error) return refuse(refusalText(error));
  return go(brandId, "discovery", "notice", `Niche saved: ${niche}.`);
}

/** The network name stored with an offer: the chosen platform's short name. */
async function network({ supabase, answers }: Opened): Promise<string> {
  const { data } = await supabase.from("aff_platforms").select("key").eq("id", String(answers("platform").platform_id ?? "")).maybeSingle();
  return (data?.key as string | undefined) ?? "other";
}

export async function pasteCandidates(_: FormResult, formData: FormData): Promise<FormResult> {
  const opened = await open(formData);
  const { brandId, supabase, answers } = opened;
  const source = text(formData, "source_url");
  const checked = text(formData, "checked_on");
  const { candidates, unread, problem } = parseCandidates(String(formData.get("table") ?? ""));
  if (problem) return refuse(problem);
  const missing = sourceProblem(source, checked, today());
  if (missing) return refuse(`Source: ${missing}.`);
  if (!candidates.length) return refuse("No product could be read.", ...unread.slice(0, 5).map((line) => `Line ${line.line}: ${line.reason}`));

  const { data: added, error } = await supabase.rpc("save_candidates", {
    p_brand: brandId, p_network: await network(opened), p_source: source, p_checked: checked, p_rows: candidates,
  });
  if (error) return refuse(refusalText(error));
  const refusal = await saveStep(supabase, brandId, "discovery", { answers: { ...answers("discovery"), unread: unread.slice(0, 20) } });
  if (refusal) return refuse(refusal);
  const updated = candidates.length - Number(added);
  return go(brandId, "discovery", "notice",
    `${added} added${updated ? `, ${updated} updated` : ""}.${unread.length ? ` ${unread.length} could not be read; see the list below.` : ""}`);
}

const SINGLE_FIELDS = ["name", "seller_ref", "sales_page_url", "gravity", "payout", "epc", "conversion_rate", "refund_rate", "recurring", "cookie_days"] as const;

export async function addCandidate(_: FormResult, formData: FormData): Promise<FormResult> {
  const opened = await open(formData);
  const { brandId, supabase } = opened;
  const row = readCandidate(Object.fromEntries(SINGLE_FIELDS.map((name) => [name, text(formData, name)])));
  if (typeof row === "string") return refuse(row);
  const source = text(formData, "source_url");
  const checked = text(formData, "checked_on");
  const hasFigures = Object.keys(row.facts).length > 0 || row.market !== undefined;
  const missing = hasFigures ? sourceProblem(source, checked, today()) : undefined;
  if (missing) return refuse(`Source: ${missing}.`);
  const { error } = await supabase.rpc("save_candidates", {
    p_brand: brandId, p_network: await network(opened), p_source: hasFigures ? source : null, p_checked: hasFigures ? checked : null, p_rows: [row],
  });
  if (error) return refuse(refusalText(error));
  return go(brandId, "discovery", "notice", `${row.name} saved.`);
}

/** Takes a candidate off the list. Its record stays, and pasting it again brings it back. */
export async function removeCandidate(formData: FormData) {
  const opened = await open(formData);
  const { brandId, supabase, isDone } = opened;
  const row = await candidate(opened, formData);
  if (row.status === "approved") go(brandId, "discovery", "error", `${row.name} is approved, so it cannot be removed here.`);
  const { data, error } = await supabase.from("offers").update({ status: "retired" }).eq("id", row.id).select("id");
  if (error || !data?.length) go(brandId, "discovery", "error", "Not removed. Only the owner and operators can change the list.");
  if (isDone("discovery") && (await loadCandidates(supabase, brandId)).length < MINIMUM_CANDIDATES) {
    await saveStep(supabase, brandId, "discovery", { status: "in_progress" });
  }
  go(brandId, "discovery", "notice", `${row.name} removed from the list.`);
}

export async function finishDiscovery(formData: FormData) {
  const { brandId, supabase, answers } = await open(formData);
  const count = (await loadCandidates(supabase, brandId)).length;
  const problems = [
    ...(answers("discovery").niche ? [] : ["save a niche"]),
    ...(count < MINIMUM_CANDIDATES ? [`list at least ${MINIMUM_CANDIDATES} products (${count} so far)`] : []),
  ];
  if (problems.length) go(brandId, "discovery", "error", `To continue: ${problems.join("; ")}.`);
  const refusal = await saveStep(supabase, brandId, "discovery", { status: "done" });
  if (refusal) go(brandId, "discovery", "error", refusal);
  go(brandId, "scoring", "notice", "Products listed. Now see how they score.");
}

// ---------------------------------------------------------------- Step 5

export async function saveFacts(_: FormResult, formData: FormData): Promise<FormResult> {
  const opened = await open(formData);
  const row = await candidate(opened, formData);
  const { rows, problems } = readFacts(formData, today());
  if (problems.length) return refuse(...problems);
  const { data: offer } = await opened.supabase.from("offers").select("client_id").eq("id", row.id).single();
  const { error } = await opened.supabase
    .from("aff_facts")
    .upsert(rows.map((fact) => ({ ...fact, offer_id: row.id, client_id: offer!.client_id })), { onConflict: "offer_id,metric" });
  if (error) return refuse(refusalText(error));
  return go(opened.brandId, `scoring/${row.id}`, "notice", "Figures saved and scored.");
}

export async function saveChecks(_: FormResult, formData: FormData): Promise<FormResult> {
  const opened = await open(formData);
  const { brandId, supabase, answers } = opened;
  const row = await candidate(opened, formData);
  const { rows, problems } = readChecks(formData, today());
  if (problems.length) return refuse(...problems);
  if (row.status === "approved" && rows.some((check) => check.result === "unknown")) {
    return refuse("This product is approved, so each check needs an answer: Clear or Found.");
  }
  const { data: offer } = await supabase.from("offers").select("client_id").eq("id", row.id).single();
  const { error } = await supabase
    .from("aff_offer_checks")
    .upsert(rows.map((check) => ({ ...check, offer_id: row.id, client_id: offer!.client_id })), { onConflict: "offer_id,check_key" });
  if (error) return refuse(refusalText(error));

  const found = rows.filter((check) => check.result === "found");
  if (found.length && row.status === "approved") {
    // The database has withdrawn the approval; the wizard returns to Step 5 if this was the chosen product.
    if (answers("scoring").offer_id === row.id) {
      const refusal = await saveStep(supabase, brandId, "scoring", { status: "in_progress", answers: {} });
      if (refusal) return refuse(refusal);
    }
    return go(brandId, `scoring/${row.id}`, "notice", `Checks saved. ${row.name} is no longer approved: ${CHECKS[found[0].check_key].label.toLowerCase()}. Stop promoting it and choose another product.`);
  }
  return go(brandId, `scoring/${row.id}`, "notice", "Checks saved.");
}

export async function approveProduct(_: FormResult, formData: FormData): Promise<FormResult> {
  const opened = await open(formData);
  const { brandId, supabase } = opened;
  const row = await candidate(opened, formData);
  const { data: brand } = await supabase.from("brands").select("client_id").eq("id", brandId).single();
  const result = scoreCandidate(row, await loadSearchConfig(supabase, brand!.client_id as string, brandId));
  if (result.verdict !== "ready") {
    const next = nextToFind(result);
    return refuse(
      {
        rejected: `This product cannot be approved: ${result.found.map((key) => CHECKS[key].label.toLowerCase()).join("; ")}.`,
        not_enough: `Only ${result.confidence}% of the information is known; 60% is needed.${next ? ` Start with: ${METRICS[next].label}.` : ""}`,
        weak: `It scores ${result.score}, which is below the minimum. Choose a stronger product.`,
        checks_open: "Answer all four rejection checks first.",
      }[result.verdict],
    );
  }
  const terms = text(formData, "terms_url");
  const levels = ["low", "medium", "high"];
  const compliance = text(formData, "compliance_risk");
  const restrictions = text(formData, "seller_restrictions");
  const problems = [
    ...(isHttps(terms) ? [] : ["Add the page with the seller's affiliate terms, starting with https://"]),
    ...(levels.includes(compliance) ? [] : ["Choose the claims risk."]),
    ...(levels.includes(restrictions) ? [] : ["Choose how strict the seller is."]),
    ...(formData.get("read_terms") === "yes" ? [] : ["Confirm that you have read the seller's terms."]),
  ];
  if (problems.length) return refuse(...problems);
  const rules = text(formData, "rules").split(/\r?\n/).map((line) => line.replace(/^[-*•]\s*/, "").trim().slice(0, 300)).filter(Boolean).slice(0, 30);
  const { error } = await supabase.rpc("approve_candidate", {
    p_offer: row.id, p_terms_url: terms, p_compliance: compliance, p_restrictions: restrictions,
    p_rules: rules.map((rule) => ({ rule, source: terms })), p_score: result.score, p_explanation: explainSearch(result),
  });
  if (error) return refuse(refusalText(error));

  // Step 6 belongs to the approved product: finished only if its comparison already is.
  const compared = comparisonProblems(await loadComparison(supabase, row.id), row.name).length === 0;
  const refusal =
    (await saveStep(supabase, brandId, "scoring", { status: "done", answers: { offer_id: row.id } })) ??
    (await saveStep(supabase, brandId, "comparison", { status: compared ? "done" : "in_progress" }));
  if (refusal) return refuse(refusal);
  return go(brandId, "comparison", "notice", `${row.name} approved. Now compare it with its rivals.`);
}

/** C-08: this brand's own weights. */
export async function saveWeights(_: FormResult, formData: FormData): Promise<FormResult> {
  const { brandId, supabase } = await open(formData);
  const { weights, problems } = readWeights(formData);
  if (problems.length) return refuse(...problems);
  const { data: brand } = await supabase.from("brands").select("client_id").eq("id", brandId).single();
  const { data: updated, error } = await supabase
    .from("scoring_configs").update({ weights }).eq("brand_id", brandId).eq("profile", "search").select("id");
  if (error) return refuse(refusalText(error));
  if (!updated?.length) {
    const config = await loadSearchConfig(supabase, brand!.client_id as string, brandId);
    const { error: insertError } = await supabase.from("scoring_configs").insert({
      client_id: brand!.client_id, brand_id: brandId, profile: "search", weights, scales: config.scales, minimum_score: config.minimumScore, expected_cost_per_click: 0.8,
    });
    if (insertError) return refuse(refusalText(insertError));
  }
  return go(brandId, "scoring", "notice", "Weights saved. Every product is scored again.");
}

export async function resetWeights(formData: FormData) {
  const { brandId, supabase } = await open(formData);
  const { data, error } = await supabase.from("scoring_configs").delete().eq("brand_id", brandId).eq("profile", "search").select("id");
  if (error || !data?.length) go(brandId, "scoring", "error", "The weights were not changed. Only the owner and operators can change them.");
  go(brandId, "scoring", "notice", "Back to the standard weights.");
}

// ---------------------------------------------------------------- Step 6

async function approvedOffer({ supabase, brandId, answers }: Opened) {
  const { data } = await supabase
    .from("offers").select("id, name, status").eq("brand_id", brandId).eq("id", String(answers("scoring").offer_id ?? "00000000-0000-0000-0000-000000000000")).maybeSingle();
  if (data?.status !== "approved") go(brandId, "scoring", "error", "Approve a product first.");
  return data as { id: string; name: string };
}

/** A finished comparison that a change has left incomplete is open again. */
async function recheckComparison({ supabase, brandId, isDone }: Opened, offer: { id: string; name: string }) {
  if (isDone("comparison") && comparisonProblems(await loadComparison(supabase, offer.id), offer.name).length) {
    await saveStep(supabase, brandId, "comparison", { status: "in_progress" });
  }
}

export async function pasteComparison(_: FormResult, formData: FormData): Promise<FormResult> {
  const opened = await open(formData);
  const offer = await approvedOffer(opened);
  const { products, unread } = parseComparison(String(formData.get("lines") ?? ""), today());
  const listed = unread.map((line) => `Line ${line.line}: ${line.reason}`);
  if (!products.length) return refuse("No facts could be read.", ...listed.slice(0, 8));
  const { error } = await opened.supabase.rpc("save_comparison", { p_offer: offer.id, p_products: products });
  if (error) return refuse(refusalText(error));
  const refusal = await saveStep(opened.supabase, opened.brandId, "comparison", { answers: { unread: unread.slice(0, 20) } });
  if (refusal) return refuse(refusal);
  await recheckComparison(opened, offer);
  const facts = products.reduce((sum, product) => sum + product.facts.length, 0);
  return go(opened.brandId, "comparison", "notice",
    `${facts} facts saved for ${products.length} products.${unread.length ? ` ${unread.length} could not be read; see the list below.` : ""} Open each source and confirm it.`);
}

export async function saveComparisonProduct(_: FormResult, formData: FormData): Promise<FormResult> {
  const opened = await open(formData);
  const offer = await approvedOffer(opened);
  const { name, website_url, facts, problems } = readComparisonProduct(formData, today());
  if (problems.length) return refuse(...problems);
  const { error } = await opened.supabase.rpc("save_comparison", { p_offer: offer.id, p_products: [{ name, website_url, facts }] });
  if (error) return refuse(refusalText(error));
  await recheckComparison(opened, offer);
  return go(opened.brandId, "comparison", "notice", `${name} saved.`);
}

export async function removeRival(formData: FormData) {
  const opened = await open(formData);
  const offer = await approvedOffer(opened);
  const { data, error } = await opened.supabase
    .from("aff_comparison_products").delete().eq("id", text(formData, "product_id")).eq("offer_id", offer.id).gt("position", 0).select("name");
  if (error || !data?.length) go(opened.brandId, "comparison", "error", "Not removed. Only the owner and operators can change the comparison.");
  await recheckComparison(opened, offer);
  go(opened.brandId, "comparison", "notice", `${data![0].name} removed.`);
}

export async function finishComparison(formData: FormData) {
  const opened = await open(formData);
  const offer = await approvedOffer(opened);
  const problems = comparisonProblems(await loadComparison(opened.supabase, offer.id), offer.name);
  if (problems.length) go(opened.brandId, "comparison", "error", `To finish: ${problems.join("; ")}.`);
  const refusal = await saveStep(opened.supabase, opened.brandId, "comparison", { status: "done" });
  if (refusal) go(opened.brandId, "comparison", "error", refusal);
  go(opened.brandId, "", "notice", "Comparison finished.");
}
