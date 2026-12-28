"use server";

import type { FormResult } from "@/core/components/KeepForm";
import { recordComplianceRun } from "@/core/supabase/admin";
import { isHttps } from "@/modules/affiliate/research/table";
import { launchRefusalMessage } from "@/modules/affiliate/site/launch";
import { fillTemplate, slugify } from "@/modules/affiliate/site/site";
import { go, open, refuse, text, today, type Opened } from "@/modules/affiliate/wizard/action-tools";
import { saveStep } from "@/modules/affiliate/wizard/save";
import { readPicture } from "./picture";
import { buildContext, loadBuild, namesToAvoid, PAGE_COLUMNS, type PageRow } from "./load";
import { parseNames, readName, similarity, type NameIdea } from "./names";
import { insertBlock, PAGE_TYPE_KEYS, PAGE_TYPES, parsePastedPage, prepareDraft } from "./page-types";
import { askRegistry, registryLookup } from "./registry";
import { checkSite, copiedPhrases, unfinished, type Snapshot } from "./site-check";
import { isTheme } from "./themes";

/**
 * The saves of Steps 7 to 10 (AW-11 to AW-15). The database refuses a seller's
 * name in the domain, a page that was not checked, and going live too early;
 * these actions prepare, explain and pass on its answer.
 */

const NOT_ALLOWED = "Not saved. Only the owner and operators can change the site.";
const explain = (error: { message: string; code?: string } | null) => (error?.code === "42501" ? NOT_ALLOWED : launchRefusalMessage(error?.message));

/** A change to the site ends an earlier pass; the wizard shows the check as open again. */
async function reopenCheck({ supabase, brandId, isDone }: Opened) {
  if (isDone("compliance")) await saveStep(supabase, brandId, "compliance", { status: "in_progress" });
}

// ---------------------------------------------------------------- Step 7

async function saveIdeas({ supabase, brandId }: Opened, ideas: NameIdea[]): Promise<string | null> {
  const { data: brand } = await supabase.from("brands").select("client_id").eq("id", brandId).single();
  // The database first: nothing is looked up for someone who may not save.
  const rows = ideas.map((idea) => ({ client_id: brand!.client_id, brand_id: brandId, name: idea.name, domain: idea.domain, reason: idea.reason ?? null }));
  const { error } = await supabase.from("aff_brand_names").upsert(rows, { onConflict: "brand_id,domain" });
  if (error) return explain(error);
  const lookup = registryLookup();
  const answers = await Promise.all(ideas.map((idea) => askRegistry(idea.domain, lookup)));
  await Promise.all(answers.map((answer, index) =>
    supabase.from("aff_brand_names")
      .update({ availability: answer.availability, availability_source: answer.source, checked_at: answer.source ? new Date().toISOString() : null })
      .eq("brand_id", brandId).eq("domain", ideas[index].domain)));
  return null;
}

export async function pasteNames(_: FormResult, formData: FormData): Promise<FormResult> {
  const opened = await open(formData);
  const { ideas, unread } = parseNames(String(formData.get("names") ?? ""));
  if (!ideas.length) return refuse("No names could be read.", ...unread.slice(0, 6).map((line) => `Line ${line.line}: ${line.reason}`));
  const problem = await saveIdeas(opened, ideas);
  if (problem) return refuse(problem);
  return go(opened.brandId, "brand", "notice", `${ideas.length} names saved and looked up.${unread.length ? ` Not used: ${unread.map((line) => `line ${line.line}`).join(", ")}.` : ""}`);
}

export async function addName(_: FormResult, formData: FormData): Promise<FormResult> {
  const opened = await open(formData);
  const idea = readName(text(formData, "name"), text(formData, "domain"));
  if (typeof idea === "string") return refuse(idea);
  const problem = await saveIdeas(opened, [idea]);
  if (problem) return refuse(problem);
  return go(opened.brandId, "brand", "notice", `${idea.name} saved and looked up.`);
}

export async function removeName(formData: FormData) {
  const { brandId, supabase } = await open(formData);
  const { data } = await supabase.from("aff_brand_names").delete().eq("id", text(formData, "name_id")).eq("brand_id", brandId).select("name");
  if (!data?.length) go(brandId, "brand", "error", NOT_ALLOWED);
  go(brandId, "brand", "notice", `${data![0].name} removed.`);
}

/** The name and domain are settled only when the owner has bought the domain himself. */
export async function chooseName(_: FormResult, formData: FormData): Promise<FormResult> {
  const opened = await open(formData);
  const { brandId, supabase, answers } = opened;
  const { data: idea } = await supabase.from("aff_brand_names").select("id, name, domain").eq("id", text(formData, "name_id")).eq("brand_id", brandId).maybeSingle();
  if (!idea) return refuse("Choose a name from the list first.");
  const { offer } = await loadBuild(supabase, brandId, answers("scoring").offer_id);
  const avoid = await namesToAvoid(supabase, brandId, offer);
  const { blocked } = similarity(idea, avoid.blocked);
  if (blocked.length) return refuse(`${idea.name} is too close to ${blocked.join(", ")}. The affiliate rules do not allow another company's name or a misspelling of it. Choose another name.`);
  const problems = [
    ...(formData.get("searched") === "yes" ? [] : ["Search the trademark registers, then tick the box."]),
    ...(formData.get("bought") === "yes" ? [] : ["Buy the domain on your registrar's own site, then tick the box."]),
  ];
  if (problems.length) return refuse(...problems);
  const { data, error } = await supabase.from("brands").update({ name: idea.name, domain: idea.domain }).eq("id", brandId).select("id");
  if (error?.code === "23505") return refuse("Another brand on this platform already uses that domain.");
  if (error || !data?.length) return refuse(error ? explain(error) : NOT_ALLOWED);
  const refusal = await saveStep(supabase, brandId, "brand", { status: "done", answers: { name: idea.name, domain: idea.domain } });
  if (refusal) return refuse(refusal);
  await reopenCheck(opened);
  return go(brandId, "site", "notice", `Your site is now ${idea.name}, at ${idea.domain}.`);
}

// ---------------------------------------------------------------- Step 8

/** AW-12: saves the site's details, look and link, and prepares every page that does not exist yet. */
export async function prepareSite(_: FormResult, formData: FormData): Promise<FormResult> {
  const opened = await open(formData);
  const { brandId, supabase, answers } = opened;
  const build = await loadBuild(supabase, brandId, answers("scoring").offer_id);
  const { brand, offer } = build;
  if (!offer) return refuse("Approve a product in Step 5 first.");
  const details = { tagline: text(formData, "tagline").slice(0, 90), operator: text(formData, "operator").slice(0, 120), address: text(formData, "address").slice(0, 300), email: text(formData, "email").slice(0, 120) };
  const theme = text(formData, "theme");
  const link = text(formData, "affiliate_link");
  const problems = [
    ...(details.tagline.length < 10 ? ["Write the site's headline, in 10 to 90 characters."] : []),
    ...(details.operator ? [] : ["Enter who runs the site."]),
    ...(details.address ? [] : ["Enter a postal address. The legal pages show it."]),
    ...(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email) ? [] : ["Enter a contact email address."]),
    ...(isTheme(theme) ? [] : ["Choose a look."]),
    ...(isHttps(link) ? [] : ["Enter your affiliate link, starting with https://"]),
  ];
  if (problems.length) return refuse(...problems);

  const profile = { ...brand.profile, ...details };
  const saved = await supabase.from("brands").update({ profile }).eq("id", brandId).select("id");
  if (saved.error || !saved.data?.length) return refuse(NOT_ALLOWED);
  for (const [fn, args] of [["set_up_site", { p_brand: brandId }], ["set_site_theme", { p_brand: brandId, p_theme: theme }]] as const) {
    const { error } = await supabase.rpc(fn, args);
    if (error) return refuse(explain(error));
  }

  // The tracked link first: every button on the site goes through it (O-06).
  const { error: offerError } = await supabase.from("offers").update({ affiliate_link: link }).eq("id", offer.id);
  if (offerError) return refuse(explain(offerError));
  const { data: tracked } = await supabase.from("tracked_links").select("id").eq("offer_id", offer.id).eq("channel", "site").order("created_at").limit(1).maybeSingle();
  const { error: linkError } = tracked
    ? await supabase.from("tracked_links").update({ destination: link }).eq("id", tracked.id)
    : await supabase.from("tracked_links").insert({ client_id: brand.client_id, brand_id: brandId, offer_id: offer.id, slug: slugify(offer.name) || "product", destination: link, channel: "site" });
  if (linkError) return refuse("The affiliate link was not saved. Try again.");

  // Pages that exist are left as they are.
  const { data: templates } = await supabase.from("compliance_templates").select("key, title, body").order("sort_order");
  const ctx = (await buildContext(supabase, { ...build, brand: { ...brand, profile } }))!;
  const base = { client_id: brand.client_id, brand_id: brandId };
  const rows = [
    ...(templates ?? []).filter((template) => !build.pages.some((page) => page.template_key === template.key)).map((template) => ({
      ...base, kind: "standard", slug: template.key, title: template.title, template_key: template.key, page_type: null, offer_id: null, summary: "", meta_title: "", meta_description: "",
      draft_body: fillTemplate(template.body, { brand: brand.name, domain: brand.domain!, ...profile }),
    })),
    ...PAGE_TYPE_KEYS.filter((type) => !build.pages.some((page) => page.page_type === type && (!page.offer_id || page.offer_id === offer.id))).map((type) => ({
      ...base, kind: PAGE_TYPES[type].kind, page_type: type, template_key: null, offer_id: PAGE_TYPES[type].kind === "offer" ? offer.id : null, ...prepareDraft(type, ctx),
    })),
  ];
  if (rows.length) {
    const { error } = await supabase.from("site_pages").insert(rows);
    if (error?.code === "23505") return refuse("A page with one of these addresses already exists. Delete or rename it on the Site and links tab, then try again.");
    if (error) return refuse(explain(error));
  }
  const refusal = await saveStep(supabase, brandId, "site", {});
  if (refusal) return refuse(refusal);
  await reopenCheck(opened);
  return go(brandId, "site", "notice", rows.length ? `${rows.length} pages prepared. Finish each one below.` : "Saved.");
}

/** The legal pages again from their templates, after the name, domain or details changed. */
export async function refreshLegalPages(formData: FormData) {
  const opened = await open(formData);
  const { brandId, supabase } = opened;
  const { data: pages } = await supabase.from("site_pages").select("id").eq("brand_id", brandId).eq("kind", "standard");
  for (const page of pages ?? []) {
    const { error } = await supabase.rpc("update_page_from_template", { p_page: page.id });
    if (error) go(brandId, "site", "error", launchRefusalMessage(error.message));
  }
  await reopenCheck(opened);
  go(brandId, "site", "notice", "The legal pages now have the current name, domain and details.");
}

async function findPage({ supabase, brandId }: Opened, formData: FormData): Promise<PageRow> {
  const { data } = await supabase.from("site_pages").select(PAGE_COLUMNS).eq("id", text(formData, "page_id")).eq("brand_id", brandId).not("page_type", "is", null).maybeSingle();
  if (!data) go(brandId, "site", "error", "That page was not found.");
  return data as unknown as PageRow;
}

async function storePage(opened: Opened, page: PageRow, change: Partial<PageRow>): Promise<string | null> {
  const { data, error } = await opened.supabase.from("site_pages").update(change).eq("id", page.id).select("id");
  if (error || !data?.length) return error ? explain(error) : NOT_ALLOWED;
  await reopenCheck(opened);
  return null;
}

export async function pastePage(_: FormResult, formData: FormData): Promise<FormResult> {
  const opened = await open(formData);
  const page = await findPage(opened, formData);
  const answer = parsePastedPage(String(formData.get("answer") ?? "").slice(0, 60_000));
  if (typeof answer === "string") return refuse(answer);
  // Notes and pictures already on the page stay on it.
  const kept = page.draft_body.match(/^\[\[(?:note|image):[^\]]+\]\]$/gm) ?? [];
  const problem = await storePage(opened, page, { ...answer, title: answer.title.slice(0, 150), draft_body: kept.reduce(insertBlock, answer.draft_body) });
  if (problem) return refuse(problem);
  return go(opened.brandId, `site/${page.id}`, "notice", "The page is filled in. Read it below, then correct anything that is not true.");
}

export async function savePage(_: FormResult, formData: FormData): Promise<FormResult> {
  const opened = await open(formData);
  const page = await findPage(opened, formData);
  const title = text(formData, "title").slice(0, 150);
  if (!title) return refuse("Enter a title.");
  const problem = await storePage(opened, page, {
    title, summary: text(formData, "summary").slice(0, 400), meta_title: text(formData, "meta_title").slice(0, 120), meta_description: text(formData, "meta_description").slice(0, 320),
    draft_body: String(formData.get("body") ?? "").replace(/\r\n?/g, "\n").slice(0, 60_000),
  });
  if (problem) return refuse(problem);
  return go(opened.brandId, `site/${page.id}`, "notice", "Saved as a draft. Visitors see nothing until you publish in Step 10.");
}

/** AW-15: a note of the owner's own, with its date and, for a test, its evidence. */
export async function addNote(_: FormResult, formData: FormData): Promise<FormResult> {
  const opened = await open(formData);
  const { supabase, brandId } = opened;
  const page = await findPage(opened, formData);
  const kind = formData.get("kind") === "test" ? "test" : "observation";
  const note = text(formData, "note");
  const happened = text(formData, "happened_on");
  const evidence = text(formData, "evidence_url");
  const picture = readPicture(formData);
  if (typeof picture === "string") return refuse(picture);
  const problems = [
    ...(note.length < 40 || note.length > 1500 ? [`Write the note in 40 to 1500 characters (${note.length} now).`] : []),
    ...(/^\d{4}-\d{2}-\d{2}$/.test(happened) && happened <= today() ? [] : ["Enter the day it happened, not in the future."]),
    ...(evidence && !isHttps(evidence) ? ["The evidence link must start with https://"] : []),
    ...(kind === "test" && !evidence && !picture ? ["A test needs evidence: add your own picture or a link that shows it."] : []),
    ...(formData.get("true") === "yes" ? [] : ["Confirm that this really happened."]),
  ];
  if (problems.length) return refuse(...problems);
  const { data: brand } = await supabase.from("brands").select("client_id").eq("id", brandId).single();
  const owner = { client_id: brand!.client_id, brand_id: brandId };
  let imageId: string | null = null;
  if (picture) {
    const { data, error } = await supabase.from("aff_images").insert({ ...owner, ...picture }).select("id").single();
    if (error) return refuse(explain(error));
    imageId = data.id;
  }
  const { data, error } = await supabase.from("aff_original_notes").insert({ ...owner, kind, note, happened_on: happened, image_id: imageId, evidence_url: evidence || null }).select("id").single();
  if (error) return refuse(explain(error));
  const problem = await storePage(opened, page, { draft_body: insertBlock(page.draft_body, `[[note:${data.id}]]`) });
  if (problem) return refuse(problem);
  return go(brandId, `site/${page.id}`, "notice", "Your note is on the page.");
}

export async function addPicture(_: FormResult, formData: FormData): Promise<FormResult> {
  const opened = await open(formData);
  const page = await findPage(opened, formData);
  const picture = readPicture(formData);
  if (!picture) return refuse("Choose a picture first.");
  if (typeof picture === "string") return refuse(picture);
  const { data: brand } = await opened.supabase.from("brands").select("client_id").eq("id", opened.brandId).single();
  const { data, error } = await opened.supabase.from("aff_images").insert({ client_id: brand!.client_id, brand_id: opened.brandId, ...picture }).select("id").single();
  if (error) return refuse(explain(error));
  const problem = await storePage(opened, page, { draft_body: insertBlock(page.draft_body, `[[image:${data.id}]]`) });
  if (problem) return refuse(problem);
  return go(opened.brandId, `site/${page.id}`, "notice", "The picture is on the page.");
}

/** Takes a note or picture off the draft. Its record goes too, unless a published page still shows it. */
export async function removeBlock(formData: FormData) {
  const opened = await open(formData);
  const page = await findPage(opened, formData);
  const block = /^(note|image):([0-9a-f-]{36})$/.exec(text(formData, "block"));
  if (!block) go(opened.brandId, `site/${page.id}`, "error", "That was not found on the page.");
  const problem = await storePage(opened, page, { draft_body: page.draft_body.replace(`[[${block![0]}]]`, "").replace(/\n{3,}/g, "\n\n") });
  if (problem) go(opened.brandId, `site/${page.id}`, "error", problem);
  await opened.supabase.from(block![1] === "note" ? "aff_original_notes" : "aff_images").delete().eq("id", block![2]).eq("brand_id", opened.brandId);
  go(opened.brandId, `site/${page.id}`, "notice", "Removed from the draft.");
}

export async function finishSite(formData: FormData) {
  const { brandId, supabase, answers } = await open(formData);
  const { pages, offer, site } = await loadBuild(supabase, brandId, answers("scoring").offer_id);
  const problems = [
    ...(offer && site?.theme ? [] : ["save the details at the top"]),
    ...PAGE_TYPE_KEYS.flatMap((type) => {
      const page = pages.find((candidate) => candidate.page_type === type);
      return !page ? [`prepare the ${PAGE_TYPES[type].label.toLowerCase()}`] : unfinished(page.draft_body) ? [`finish "${page.title}"`] : [];
    }),
  ];
  if (problems.length) go(brandId, "site", "error", `To continue: ${problems.join("; ")}.`);
  const refusal = await saveStep(supabase, brandId, "site", { status: "done" });
  if (refusal) go(brandId, "site", "error", refusal);
  go(brandId, "compliance", "notice", "Every page has its text. Now check it against the rules.");
}

/** Deletes a page about a product that is no longer the chosen one. */
export async function deleteOldPage(formData: FormData) {
  const opened = await open(formData);
  const { supabase, brandId, answers } = opened;
  const page = await findPage(opened, formData);
  if (!page.offer_id || page.offer_id === answers("scoring").offer_id) go(brandId, "site", "error", "That page is part of your site.");
  const { data, error } = await supabase.from("site_pages").delete().eq("id", page.id).select("id");
  if (error || !data?.length) go(brandId, "site", "error", NOT_ALLOWED);
  await reopenCheck(opened);
  go(brandId, "site", "notice", `"${page.title}" deleted.`);
}

// ---------------------------------------------------------------- Step 9

/** AW-13: one snapshot, checked here, recorded by the server with the snapshot's fingerprint. */
export async function runCheck(formData: FormData) {
  const { brandId, supabase } = await open(formData);
  const [{ data, error }, { data: auth }] = await Promise.all([supabase.rpc("read_compliance_snapshot", { p_brand: brandId }), supabase.auth.getUser()]);
  const row = (data as { snapshot: Snapshot; fingerprint: string }[] | null)?.[0];
  if (error || !row || !auth.user) go(brandId, "compliance", "error", launchRefusalMessage(error?.message));
  const findings = checkSite(row!.snapshot);
  const result = await recordComplianceRun(brandId, auth.user!.id, row!.fingerprint, findings);
  if (result.error) {
    go(brandId, "compliance", "error", result.error === "not_configured"
      ? "The check could not be recorded: the server has no SUPABASE_SERVICE_ROLE_KEY. Add it to the server's settings and restart. Never paste it here or in a chat."
      : launchRefusalMessage(result.error));
  }
  const refusal = await saveStep(supabase, brandId, "compliance", { status: result.passed ? "done" : "in_progress" });
  if (refusal) go(brandId, "compliance", "error", refusal);
  if (result.passed) go(brandId, "compliance", "notice", "Passed. You can go on to Step 10.");
  go(brandId, "compliance", "error", `Not passed: ${findings.length} thing${findings.length === 1 ? "" : "s"} to correct, listed below. Nothing can be published until they are.`);
}

/** Looks for the seller's own sentences in the site. The pasted text is not stored. */
export async function findCopied(_: FormResult, formData: FormData): Promise<FormResult> {
  const { brandId, supabase } = await open(formData);
  const seller = String(formData.get("seller_text") ?? "").slice(0, 200_000);
  if (seller.trim().split(/\s+/).length < 20) return refuse("Paste the text of the seller's sales page first.");
  const { data: pages } = await supabase.from("site_pages").select("title, summary, draft_body").eq("brand_id", brandId).neq("kind", "standard");
  const found = (pages ?? []).flatMap((page) => copiedPhrases(`${page.summary}\n${page.draft_body}`, seller).map((phrase) => `${page.title}: "${phrase.slice(0, 160)}"`));
  if (found.length) return refuse("These words also appear on the seller's page. Rewrite them in your own words:", ...found.slice(0, 20));
  return go(brandId, "compliance", "notice", "No run of eight or more words from the seller's page was found in your pages.");
}

// ---------------------------------------------------------------- Step 10

export async function publishPages(_: FormResult, formData: FormData): Promise<FormResult> {
  const { brandId, supabase } = await open(formData);
  const read = formData.getAll("read").map(String).filter((id) => /^[0-9a-f-]{36}$/.test(id));
  const { error } = await supabase.rpc("publish_checked_pages", { p_brand: brandId, p_read: read });
  if (error) return refuse(explain(error));
  const { data: site } = await supabase.from("aff_sites").select("status").eq("brand_id", brandId).maybeSingle();
  return go(brandId, "publish", "notice", site?.status === "live" ? "Published. Visitors see the new version now." : "Pages approved. Visitors still see nothing: the site is not live yet.");
}

export async function connectDomain(formData: FormData) {
  const { brandId, supabase } = await open(formData);
  const { data: brand } = await supabase.from("brands").select("client_id, domain").eq("id", brandId).single();
  const { error } = await supabase.from("brand_domains").insert({ client_id: brand!.client_id, brand_id: brandId, host: brand!.domain, purpose: "site" });
  if (error && error.code !== "23505") go(brandId, "publish", "error", explain(error));
  go(brandId, "publish", "notice", "Add the two records below at your registrar, then press Check domain.");
}

export async function goLiveNow(formData: FormData) {
  const { brandId, supabase } = await open(formData);
  const { error } = await supabase.rpc("go_live", { p_brand: brandId });
  if (error) go(brandId, "publish", "error", launchRefusalMessage(error.message));
  const refusal = await saveStep(supabase, brandId, "publish", {});
  if (refusal) go(brandId, "publish", "error", refusal);
  go(brandId, "publish", "notice", "Your site is live. One part is left: tell Google about it.");
}

export async function finishPublish(_: FormResult, formData: FormData): Promise<FormResult> {
  const { brandId, supabase } = await open(formData);
  const { data: site } = await supabase.from("aff_sites").select("status").eq("brand_id", brandId).maybeSingle();
  if (site?.status !== "live") return refuse("The site is not live yet.");
  if (formData.get("opened") !== "yes" || formData.get("submitted") !== "yes") return refuse("Open the sitemap and submit it to Google, then tick both boxes.");
  const refusal = await saveStep(supabase, brandId, "publish", { status: "done", answers: { sitemap_submitted_on: today() } });
  if (refusal) return refuse(refusal);
  return go(brandId, "", "notice", "Your site is live and Google knows about it.");
}
