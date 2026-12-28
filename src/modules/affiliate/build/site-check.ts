import { checkContent } from "@/core/compliance/compliance";
import type { RuleArea } from "@/modules/affiliate/platforms/platforms";
import { similarity } from "./names";
import { countWords, PAGE_TYPE_KEYS, PAGE_TYPES, TODO, type PageType } from "./page-types";

/**
 * Step 9: the whole site against the rules (AW-13, K-05), from one snapshot
 * taken by the database. Every finding names the rule, the text and the fix.
 * It judges wording and structure; it cannot tell whether a statement is true.
 */
export interface SnapshotPage {
  id: string;
  kind: "standard" | "offer" | "article";
  page_type: PageType | null;
  slug: string;
  title: string;
  summary: string;
  body: string;
  meta_title: string;
  meta_description: string;
  offer_id: string | null;
  template_key: string | null;
}
export interface Snapshot {
  brand: { name: string; domain: string | null; operator: string | null; address: string | null; email: string | null; tagline: string | null };
  theme: string | null;
  pages: SnapshotPage[];
  offers: {
    id: string; name: string; status: string; network: string; seller_ref: string | null; affiliate_link: string | null; sales_page_url: string | null;
    rules: { rule: string }[] | null; banned_claims: string[] | null; site_link: string | null;
  }[];
  rivals: string[];
  notes: { id: string; kind: "test" | "observation"; note: string; happened_on: string; image_id: string | null; evidence_url: string | null }[];
  images: { id: string; alt: string; rights: "own" | "licensed"; credit: string | null; source_url: string | null }[];
  platform_rules: { platform: string; area: RuleArea; rule: string | null; source_url: string | null; last_checked: string | null }[];
}

export interface Finding {
  rule: string;
  /** The platform rule this belongs to, when there is one. */
  area?: RuleArea;
  page_id?: string;
  page?: string;
  text?: string;
  fix: string;
}

const LEGAL = ["affiliate-disclosure", "privacy", "terms", "contact"];
const FIRST_HAND = "Implies first-hand use of the product";
const FIXES: Record<string, string> = {
  "Unsubstantiated superlative": "Say what it does, not that it is the best.",
  "False scarcity or urgency": "Remove it. The reader can decide in their own time.",
  "Absolute or health claim": "Say what the seller states, or remove it.",
  "Banned by the seller's rules": "The seller does not allow this wording. Remove it.",
};

const PATTERNS: { rule: string; area?: RuleArea; pattern: RegExp; fix: string }[] = [
  { rule: "States a price", area: "price", pattern: /(?:US)?[$€£₹]\s?\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)?\s?(?:dollars?|USD|euros?|EUR|pounds sterling|rupees|INR)\b/gi, fix: "Remove the figure and write \"see the current price on the official site\"." },
  { rule: "Offers a discount", area: "price", pattern: /\b(?:discounts?|coupons?|promo codes?|\d+% off|special offers?|sale price|exclusive deals?|free bonus(?:es)?)\b/gi, fix: "Remove it. Discounts and bonuses are the seller's to announce." },
  { rule: "Poses as neutral", area: "disclosure", pattern: /(?<!\bnot )\b(?:unbiased|impartial|neutral|completely independent|no commercial interest)\b/gi, fix: "Remove the word. The site is paid by one of the sellers, and the rules forbid posing as neutral." },
  { rule: "Rating or testimonial that cannot be verified", pattern: /[★☆⭐]|\b\d(?:\.\d)?\s?(?:\/\s?5|out of (?:5|five))(?!\d)|\b(?:five|5)[- ]star\b|\bcustomers? (?:say|love|rave)\b|\btestimonials?\b/gi, fix: "Remove it. The site publishes no ratings or testimonials." },
  { rule: "Affiliate link typed into the text", pattern: /https?:\/\/[^\s)]*(?:hop\.clickbank\.net|amzn\.to|[?&](?:tag|hop|affiliate|aff_id|aff)=)[^\s)]*/gi, fix: "Use a button line such as [[cta:See it on the official site]] instead, so the link is labelled and counted." },
];

const words = (text: string) => text.toLowerCase().normalize("NFKD").match(/[a-z0-9']+/g) ?? [];

/** Runs of eight or more words that also appear in the seller's own text. */
export function copiedPhrases(page: string, seller: string, size = 8): string[] {
  const known = new Set<string>();
  const theirs = words(seller);
  for (let i = 0; i + size <= theirs.length; i++) known.add(theirs.slice(i, i + size).join(" "));
  const ours = words(page.replace(/\]\([^)]*\)/g, "]"));
  const found: string[] = [];
  for (let i = 0; i + size <= ours.length; i++) {
    let end = i + size;
    if (!known.has(ours.slice(i, end).join(" "))) continue;
    while (end < ours.length && known.has(ours.slice(end - size + 1, end + 1).join(" "))) end++;
    found.push(ours.slice(i, end).join(" "));
    i = end - 1;
  }
  return found;
}

const blocks = (body: string, kind: "note" | "image") => [...body.matchAll(new RegExp(`\\[\\[${kind}:([^\\]]*)\\]\\]`, "g"))].map((match) => match[1]);

export function checkSite(site: Snapshot): Finding[] {
  const findings: Finding[] = [];
  const { brand, pages } = site;
  const typed = pages.filter((page) => page.page_type);
  const content = pages.filter((page) => page.kind !== "standard");
  const approved = site.offers.filter((offer) => offer.status === "approved");

  // ---- The brand and its domain
  if (!brand.domain) findings.push({ rule: "No domain", area: "domain", fix: "Choose a domain in Step 7." });
  for (const [label, value] of [["operator name", brand.operator], ["address", brand.address], ["contact email", brand.email]] as const) {
    if (!value?.trim()) findings.push({ rule: "Business details missing", text: label, fix: "Fill it in at the top of Step 8." });
  }
  if (!brand.tagline?.trim()) findings.push({ rule: "Home page has no headline", fix: "Write the site's headline at the top of Step 8." });
  const names = [...approved.flatMap((offer) => [offer.name, offer.seller_ref ?? ""]), ...site.rivals, "ClickBank", "Amazon"].filter(Boolean);
  for (const name of similarity({ name: brand.name, domain: brand.domain ?? "none.invalid" }, names).blocked) {
    findings.push({ rule: "Uses another company's name", area: "domain", text: `${brand.name}, ${brand.domain ?? "no domain"}`, fix: `It is too close to "${name}". Choose another name in Step 7.` });
  }
  if (!site.theme) findings.push({ rule: "No design chosen", fix: "Choose a look in Step 8." });

  // ---- All ten pages, once each
  for (const key of LEGAL) {
    if (!pages.some((page) => page.template_key === key)) findings.push({ rule: "Page missing", text: key.replace("-", " "), fix: "Create the legal pages in Step 8." });
  }
  for (const type of PAGE_TYPE_KEYS) {
    if (!typed.some((page) => page.page_type === type)) findings.push({ rule: "Page missing", text: PAGE_TYPES[type].label, fix: "Prepare it in Step 8." });
  }

  // ---- Each page
  const slugs = new Set(pages.map((page) => page.slug));
  const noteUse = new Map<string, string>();
  for (const page of pages) {
    const add = (finding: Omit<Finding, "page" | "page_id">) => findings.push({ ...finding, page: page.title, page_id: page.id });
    if (!page.body.trim()) add({ rule: "Page is empty", fix: "Write it in Step 8." });
    for (const left of [...page.body.matchAll(/\[Write:[^\]]*\]/g), ...page.body.matchAll(/\{\{[^}]*\}\}/g)]) add({ rule: "Unfinished text", text: left[0], fix: "Replace it with the finished text." });

    if (page.kind === "standard") {
      if (page.template_key === "affiliate-disclosure" && !page.body.includes(brand.name)) add({ rule: "Legal page names another brand", area: "disclosure", fix: "Press \"Refresh the legal pages\" in Step 8." });
      if ((page.template_key === "privacy" || page.template_key === "terms") && brand.domain && !page.body.includes(brand.domain)) add({ rule: "Legal page names another domain", fix: "Press \"Refresh the legal pages\" in Step 8." });
      if (page.template_key === "contact" && brand.email && !page.body.includes(brand.email)) add({ rule: "Contact page has another email address", fix: "Press \"Refresh the legal pages\" in Step 8." });
      continue; // The legal pages are the compliance text itself (K-05).
    }

    const offer = site.offers.find((candidate) => candidate.id === page.offer_id);
    const banned = site.offers.flatMap((candidate) => candidate.banned_claims ?? []);
    const visible = [page.title, page.summary, page.meta_title, page.meta_description, page.body].join("\n");
    const noteIds = blocks(page.body, "note");
    const notes = noteIds.map((id) => site.notes.find((note) => note.id === id));
    const proven = notes.some((note) => note?.kind === "test");

    if (page.kind === "offer" && offer?.status !== "approved") add({ rule: "Product not approved", text: offer?.name, fix: "Approve the product in Step 5, or delete this page." });
    if (page.kind === "offer" && !/\[\[cta:.+\]\]/.test(page.body)) add({ rule: "No labelled affiliate button", area: "disclosure", fix: "Add a line such as [[cta:See it on the official site]]." });
    if (page.kind === "offer" && !offer?.site_link) add({ rule: "Affiliate link missing", fix: "Add your affiliate link for this product in Step 8." });

    const wording = (text: string, allowed: boolean, where?: string) => {
      for (const problem of checkContent(text, banned).problems) {
        if (problem.rule === FIRST_HAND) {
          if (!allowed) add({ rule: "Claims first-hand use without evidence", text: problem.match, fix: `${where ?? ""}Remove it, or add a dated test note with evidence to this page in Step 8.` });
        } else add({ rule: problem.rule, text: problem.match, fix: `${where ?? ""}${FIXES[problem.rule] ?? "Change this wording."}` });
      }
      for (const { pattern, ...rest } of PATTERNS) {
        for (const match of new Set([...text.matchAll(pattern)].map((found) => found[0].trim()))) add({ ...rest, text: match, fix: `${where ?? ""}${rest.fix}` });
      }
    };
    wording(visible, proven);
    for (const raw of new Set(site.offers.flatMap((candidate) => [candidate.affiliate_link, candidate.site_link]))) {
      if (raw && page.body.includes(raw)) add({ rule: "Affiliate link typed into the text", text: raw, fix: "Use a button line such as [[cta:See it on the official site]] instead." });
    }

    // Notes and pictures
    noteIds.forEach((id, index) => {
      const note = notes[index];
      if (!note) return add({ rule: "Note not found", text: id, fix: "Remove the line, or add the note again in Step 8." });
      wording(note.note, note.kind === "test", "In your own note: ");
      const other = noteUse.get(id);
      if (other && other !== page.id) add({ rule: "Same note on two pages", text: note.note.slice(0, 80), fix: "Write a different note for this page." });
      else noteUse.set(id, page.id);
    });
    for (const id of blocks(page.body, "image")) if (!site.images.some((image) => image.id === id)) add({ rule: "Picture not found", text: id, fix: "Remove the line, or add the picture again in Step 8." });

    // Links inside the site
    for (const [, target] of page.body.matchAll(/\]\(\/([^)\s#?]*)[^)\s]*\)/g)) {
      if (target && !slugs.has(target)) add({ rule: "Link to a page that does not exist", text: `/${target}`, fix: "Correct the address or remove the link." });
    }

    // Search fields
    const size = (label: string, value: string, min: number, max: number) => {
      if (value.trim().length < min || value.trim().length > max) add({ rule: `${label} is ${value.trim().length < min ? "too short" : "too long"}`, text: value || "(empty)", fix: `Use ${min} to ${max} characters.` });
    };
    if (page.page_type) {
      size("Search title", page.meta_title, 20, 65);
      size("Search description", page.meta_description, 70, 165);
      const twin = content.find((other) => other.id < page.id && other.meta_title && other.meta_title.trim().toLowerCase() === page.meta_title.trim().toLowerCase());
      if (twin) add({ rule: "Same search title as another page", text: page.meta_title, fix: `"${twin.title}" already uses it. Give each page its own.` });

      const rule = PAGE_TYPES[page.page_type];
      const count = countWords(page.body);
      if (count < rule.minWords) add({ rule: "Page is too thin", text: `${count} words`, fix: `Write at least ${rule.minWords} words that help the reader decide.` });
      if (rule.needsNote && !notes.some(Boolean)) add({ rule: "Nothing original on this page", fix: "Add one note or observation of your own in Step 8. Search engines treat pages that only repeat the seller as spam." });
      if (page.page_type === "review") {
        if (!/^## .*(?:look elsewhere|not suit|not for)/im.test(page.body)) add({ rule: "Does not say who should look elsewhere", fix: "Keep a section headed \"Who should look elsewhere\"." });
      }
      if (rule.kind === "offer" && !proven && !/have not used the product/i.test(page.body)) add({ rule: "Does not say that you have not used the product", area: "disclosure", fix: "Keep the section \"How we prepared this page\" with its fixed wording." });
      // The template says "The other products listed do not pay us" on this page; it must be true.
      if (page.page_type === "comparison" || page.page_type === "best_for") {
        for (const rival of approved.filter((other) => other.id !== page.offer_id && site.rivals.some((name) => name.trim().toLowerCase() === other.name.trim().toLowerCase()))) {
          add({ rule: "Says a rival does not pay you, but it does", area: "disclosure", text: rival.name, fix: "Leave this product out of the comparison in Step 6, or stop promoting it." });
        }
      }
    }
  }

  // ---- The platform's own wording
  if (approved.some((offer) => offer.network === "amazon_associates") && !pages.some((page) => /As an Amazon Associate I earn from qualifying purchases/i.test(page.body))) {
    findings.push({ rule: "Amazon's required sentence is missing", area: "disclosure", fix: "Add \"As an Amazon Associate I earn from qualifying purchases.\" to the About page." });
  }
  return findings;
}

export const unfinished = (body: string) => TODO.test(body) || !body.trim();
