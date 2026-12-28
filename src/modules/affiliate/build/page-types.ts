import type { ComparisonProduct, Criterion } from "@/modules/affiliate/research/comparison";
import { slugify } from "@/modules/affiliate/site/site";

/**
 * The six pages of a review site beside its four legal pages (AW-12). Each has
 * a draft the app prepares from facts already confirmed in Step 6, and a
 * prompt for finishing it in the owner's own assistant.
 */
export const PAGE_TYPES = {
  review: { label: "Main review", kind: "offer", minWords: 400, needsNote: true, about: "The product you promote: what it is, who it suits, and who should look elsewhere." },
  comparison: { label: "Comparison", kind: "offer", minWords: 300, needsNote: true, about: "Your product beside its rivals, saying openly which one pays you." },
  best_for: { label: "\"Best for\" guide", kind: "offer", minWords: 300, needsNote: true, about: "Which product suits which kind of reader, and the criteria you used." },
  buying_guide: { label: "Buying guide", kind: "article", minWords: 400, needsNote: true, about: "How to choose in this niche, useful even to someone who buys nothing." },
  faq: { label: "Questions and answers", kind: "article", minWords: 200, needsNote: false, about: "Short answers to what readers ask." },
  about: { label: "About", kind: "article", minWords: 60, needsNote: false, about: "Who runs the site and how its pages are made." },
} as const;
export type PageType = keyof typeof PAGE_TYPES;
export const PAGE_TYPE_KEYS = Object.keys(PAGE_TYPES) as PageType[];
export const isPageType = (key: unknown): key is PageType => typeof key === "string" && Object.hasOwn(PAGE_TYPES, key);

export interface BuildContext {
  brand: string;
  operator: string;
  email: string;
  niche: string;
  product: string;
  /** Position 0 is the product, then its rivals. */
  products: ComparisonProduct[];
  sellerRules: string[];
}

export interface PageDraft {
  slug: string;
  title: string;
  summary: string;
  meta_title: string;
  meta_description: string;
  draft_body: string;
}

/** What still has to be written. The compliance check refuses a page that keeps one. */
export const TODO = /\[Write:[^\]]*\]/;

export const HOW_PREPARED =
  "This page summarizes information published by the product's creator. It is an overview, not a hands-on review: we have not used the product ourselves. Please confirm the details on the official page before you buy.";

const PUBLIC: Criterion[] = ["features", "strengths", "weaknesses", "best_for"];
const HEADINGS: Partial<Record<Criterion, string>> = { features: "Main features", strengths: "Strengths", weaknesses: "Weaknesses", best_for: "Suits" };
const cell = (text: string) => text.replace(/\s*\n\s*/g, " ").replace(/\|/g, "/");
const fact = (product: ComparisonProduct | undefined, criterion: Criterion) =>
  product?.aff_comparison_facts.find((candidate) => candidate.criterion === criterion && candidate.confirmed && candidate.value);

/** The comparison as a table: confirmed facts only, never the price or the commission. */
export function comparisonTable(products: ComparisonProduct[]): string {
  const list = [...products].sort((a, b) => a.position - b.position);
  return [
    `| | ${list.map((product) => cell(product.name)).join(" | ")} |`,
    `| --- |${" --- |".repeat(list.length)}`,
    ...PUBLIC.map((criterion) => `| ${HEADINGS[criterion]} | ${list.map((product) => cell(fact(product, criterion)?.value ?? "Not stated")).join(" | ")} |`),
  ].join("\n");
}

/** Where the facts came from, one line for each page used. */
export function sourceList(products: ComparisonProduct[]): string {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const product of [...products].sort((a, b) => a.position - b.position)) {
    for (const criterion of PUBLIC) {
      const found = fact(product, criterion);
      if (!found?.source_url || seen.has(found.source_url)) continue;
      seen.add(found.source_url);
      lines.push(`- ${product.name}: [${new URL(found.source_url).hostname}](${found.source_url}), checked ${found.checked_on}`);
    }
  }
  return lines.join("\n");
}

const niceNiche = (niche: string) => niche.charAt(0).toLowerCase() + niche.slice(1);
const cut = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1).replace(/\s+\S*$/, "")}`);

export const pageSlug = (type: PageType, ctx: Pick<BuildContext, "product" | "niche">): string =>
  ({
    review: `${slugify(ctx.product).slice(0, 45)}-review`,
    comparison: `${slugify(ctx.product).slice(0, 40)}-alternatives`,
    best_for: `which-${slugify(ctx.niche).slice(0, 40)}-suits-you`,
    buying_guide: `how-to-choose-${slugify(ctx.niche).slice(0, 40)}`,
    faq: "questions",
    about: "about",
  })[type].replace(/-+/g, "-");

export function prepareDraft(type: PageType, ctx: BuildContext): PageDraft {
  const { product, niche: rawNiche, brand, operator, email } = ctx;
  const niche = niceNiche(rawNiche);
  const own = ctx.products.find((candidate) => candidate.position === 0);
  const rivals = ctx.products.filter((candidate) => candidate.position > 0);
  const link = (page: PageType, label: string) => `[${label}](/${pageSlug(page, ctx)})`;
  const say = (criterion: Criterion, otherwise: string) => fact(own, criterion)?.value ?? `[Write: ${otherwise}]`;
  const button = `[[cta:See ${product} on its official site]]`;
  const sources = ["## Sources", "", sourceList(ctx.products) || "[Write: the pages your facts came from]"];
  const prepared = ["## How we prepared this page", "", HOW_PREPARED];

  const page = {
    review: {
      title: `${product} review: what it offers and who it suits`,
      summary: `An independent overview of ${product}: what the seller says you get, where it falls short, and who should look elsewhere.`,
      meta_title: cut(`${product} review: features, limits and who it suits`, 65),
      meta_description: cut(`An independent look at ${product}: main features, strengths, weaknesses, and who should choose something else. Sources listed.`, 160),
      body: [
        `[Write: two or three sentences saying what ${product} is and who it is for]`, "", button, "",
        "## At a glance", "", `**What it does.** ${say("features", "the main features, in your own words")}`, "", `**Suits.** ${say("best_for", "the kind of buyer it fits")}`, "",
        "## What you get", "", "[Write: a list of what is included, according to the seller]", "",
        "## Strengths", "", say("strengths", "what it does better than the others"), "", "## Weaknesses", "", say("weaknesses", "where it falls short"), "",
        "## Who should look elsewhere", "", `[Write: two or three kinds of people it does not suit]. See ${link("comparison", `the alternatives to ${product}`)}.`, "",
        button, "", ...prepared, "", ...sources,
      ],
    },
    comparison: {
      title: `${product} and ${rivals.length} alternatives compared`,
      summary: `${product} beside ${rivals.map((rival) => rival.name).join(", ")}, using each maker's own published information.`,
      meta_title: cut(`${product} alternatives: ${rivals.length} options compared`, 65),
      meta_description: cut(`${product} compared with ${rivals.map((rival) => rival.name).join(", ")}: features, strengths and weaknesses, with a source for each fact.`, 160),
      body: [
        "[Write: two or three sentences on what kind of reader is choosing between these]", "",
        "## Side by side", "", comparisonTable(ctx.products), "",
        ...rivals.flatMap((rival) => [`## When ${rival.name} is the better choice`, "", `[Write: who should pick ${rival.name} instead, and why]`, ""]),
        `## When ${product} is the better choice`, "", `[Write: who should pick ${product}]. Read ${link("review", `the full ${product} review`)}.`, "", button, "",
        ...prepared, "", ...sources,
      ],
    },
    best_for: {
      title: `Which ${niche} suits you? A guide by need`,
      summary: `Match what you need to the product that fits, with the criteria behind each suggestion.`,
      meta_title: cut(`Which ${niche} suits you? A guide by need`, 65),
      meta_description: cut(`Match your need to the right ${niche}. Each suggestion names its reasons and its limits, and the criteria are listed.`, 160),
      body: [
        "[Write: two sentences on who this guide is for]", "", "## The criteria", "", "[Write: three or four things that decide the choice in this niche]", "",
        ...[...ctx.products].sort((a, b) => a.position - b.position).flatMap((item) => [
          `## ${item.name}`, "", `**Suits.** ${fact(item, "best_for")?.value ?? "[Write: the kind of buyer it fits]"}`, "", `**Watch for.** ${fact(item, "weaknesses")?.value ?? "[Write: its main limit]"}`, "",
          ...(item.position === 0 ? [button, ""] : []),
        ]),
        `See ${link("comparison", "the full comparison")} or ${link("buying_guide", "how to choose")}.`, "", ...prepared, "", ...sources,
      ],
    },
    buying_guide: {
      title: `How to choose ${niche}`,
      summary: "The questions to ask before you pay, in the order that saves the most time.",
      meta_title: cut(`How to choose ${niche}: a plain guide`, 65),
      meta_description: cut(`What to decide before you buy ${niche}: your need, the limits to look for, refund terms, and the questions to ask the seller.`, 160),
      body: [
        "[Write: two or three sentences on the most common mistake buyers make here]", "", "## Start with what you need to do", "", "[Write: how to describe the job before looking at products]", "",
        "## What to check before you pay", "", "[Write: a numbered list of five or six checks]", "", "## Limits that sellers mention quietly", "", "[Write: typical limits and where to find them]", "",
        "## Refunds and support", "", "[Write: what to read in the seller's terms]", "", "## When you do not need to buy anything", "", "[Write: free or simpler options]", "",
        `When you are ready to compare, see ${link("best_for", "which one suits you")}.`,
      ],
    },
    faq: {
      title: `Questions about ${niche}`,
      summary: "Short answers, with links to the longer ones.",
      meta_title: cut(`Questions about ${niche}, answered`, 65),
      meta_description: cut(`Short, plain answers to common questions about ${niche} and ${product}, with links to the sources and longer guides.`, 160),
      body: [
        `### What is ${product}?`, "", "[Write: a two-sentence answer]", "", `### How much does ${product} cost?`, "", "Prices change, so we do not list them. See the current price on the official site.", "",
        "### Can I get a refund?", "", "[Write: what the seller states about refunds, and where]", "", "### Is there a free alternative?", "", "[Write: an honest answer]", "",
        `### How does ${brand} earn money?`, "", "Some links on this site pay us a commission if you buy. It does not change your price. [Read our disclosure](/affiliate-disclosure).", "",
        `More: ${link("review", `${product} review`)}, ${link("buying_guide", "how to choose")}.`,
      ],
    },
    about: {
      title: `About ${brand}`,
      summary: `Who runs ${brand}, how its pages are made, and how it earns money.`,
      meta_title: cut(`About ${brand}: who we are and how we work`, 65),
      meta_description: cut(`${brand} is an independent site about ${niche}. Read who runs it, how its pages are prepared, and how it earns money.`, 160),
      body: [
        `${brand} is an independent website about ${niche}. It is run by ${operator}.`, "", "[Write: two or three true sentences on who you are and why you cover this subject]", "",
        "## How we work", "", "- We read what each maker publishes, note where we read it, and list the source.", "- When we have used something ourselves, we say so and show the date and the evidence. Otherwise we say that we have not.",
        "- We describe who a product does not suit, including the ones that pay us.", "", "## How we earn money", "",
        `Some links pay us a commission when a reader buys. [Our disclosure](/affiliate-disclosure) explains how.`, "", "## Contact", "", `Write to ${email}.`,
      ],
    },
  }[type];
  const { body, ...rest } = page;
  return { ...rest, slug: pageSlug(type, ctx), draft_body: body.join("\n") };
}

/** The prompt that finishes one page (D4). It carries the facts, so nothing needs to be invented. */
export function pagePrompt(type: PageType, ctx: BuildContext, draft: Omit<PageDraft, "slug">): string {
  return `Finish this page for ${ctx.brand}, an independent affiliate website about ${ctx.niche}. American English.

Page: ${PAGE_TYPES[type].label}. ${PAGE_TYPES[type].about}
At least ${PAGE_TYPES[type].minWords} words in the body.

Rules
- Replace every [Write: ...] with real text. Keep the headings, tables, links and lines in double square brackets exactly as they are.
- Use only facts in the draft below, or facts you read on a page whose address you add under "## Sources". Never invent a fact, rating, quotation, test or experience.
- We have not used the product. Never write "we tested", "I tried" or similar.
- Attribute claims: "the seller states". Never promise a result.
- No prices, discounts, urgency, "best", "#1", "guaranteed", star ratings or testimonials. Never call the site neutral or unbiased.
- Plain words, short sentences, no hype. Write in your own words; do not copy sentences from any page.
${ctx.sellerRules.length ? `- The seller also requires: ${ctx.sellerRules.join("; ")}.\n` : ""}
Answer in exactly this form, with nothing before or after:
TITLE: ${draft.title}
SEARCH TITLE: (20 to 65 characters)
SEARCH DESCRIPTION: (70 to 165 characters)
SUMMARY: (one or two sentences)
BODY:
(the finished page)

The draft:
TITLE: ${draft.title}
SEARCH TITLE: ${draft.meta_title}
SEARCH DESCRIPTION: ${draft.meta_description}
SUMMARY: ${draft.summary}
BODY:
${draft.draft_body}`;
}

/** Reads the assistant's answer back into the page's fields, or says why it cannot. */
export function parsePastedPage(text: string): Omit<PageDraft, "slug"> | string {
  const clean = text.replace(/\r\n?/g, "\n").trim().replace(/^```[a-z]*\n/i, "").replace(/\n```$/, "");
  const at = /^\W{0,2}BODY\W{0,3}[ \t]*$/im.exec(clean);
  if (!at) return "The answer has no line that says BODY:. Copy the whole answer, from TITLE: to the end.";
  const head = clean.slice(0, at.index);
  const field = (label: string) => new RegExp(`^\\W{0,2}${label}\\W{0,2}:\\W{0,2}[ \\t]*(.+)$`, "im").exec(head)?.[1].replace(/\*+$/, "").trim() ?? "";
  const page = {
    title: field("(?:PAGE )?TITLE"), meta_title: field("SEARCH TITLE"), meta_description: field("SEARCH DESCRIPTION"), summary: field("SUMMARY"),
    draft_body: clean.slice(at.index + at[0].length).trim(),
  };
  const missing = [!page.title && "TITLE", !page.meta_title && "SEARCH TITLE", !page.meta_description && "SEARCH DESCRIPTION", !page.summary && "SUMMARY", !page.draft_body && "the text under BODY"].filter(Boolean);
  return missing.length ? `The answer is missing: ${missing.join(", ")}.` : page;
}

/** Puts a note or picture into a page: before the closing sections, or at the end. */
export function insertBlock(body: string, block: string): string {
  if (body.includes(block)) return body;
  const at = body.search(/^## (?:How we prepared|Sources)/m);
  return at < 0 ? `${body.trimEnd()}\n\n${block}` : `${body.slice(0, at).trimEnd()}\n\n${block}\n\n${body.slice(at)}`;
}

/** Words a reader sees, without the markup. */
export const countWords = (body: string) =>
  body.replace(/\[\[[^\]]*\]\]/g, " ").replace(/\]\([^)]*\)/g, "]").replace(/[|#*[\]_-]+/g, " ").split(/\s+/).filter((word) => /[a-z0-9]/i.test(word)).length;
