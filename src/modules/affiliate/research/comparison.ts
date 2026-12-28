import { columnKey, isBlank, isHttps, parseTable } from "./table";
import type { UnreadLine } from "./candidates";

/** Step 6: the chosen product beside three to five real rivals (AW-10). */
export const CRITERIA = {
  price_range: { label: "Price range", hint: "For your own reference. Prices are not shown on the site unless the platform allows it." },
  features: { label: "Main features", hint: "What it does, in your own words." },
  strengths: { label: "Strengths", hint: "What it does better than the others here." },
  weaknesses: { label: "Weaknesses", hint: "Be fair to every product, including the one that pays you." },
  best_for: { label: "Suits", hint: "The kind of buyer it fits." },
  commission: { label: "Commission", hint: "What it would pay you. Never shown on the site." },
} as const;
export type Criterion = keyof typeof CRITERIA;
export const CRITERION_KEYS = Object.keys(CRITERIA) as Criterion[];
export const MINIMUM_RIVALS = 3;
export const MAXIMUM_RIVALS = 5;
/** A product needs this many of the six filled in to be a fair comparison. */
export const MINIMUM_KNOWN = 4;

export interface ComparisonFact {
  criterion: Criterion;
  value: string | null;
  source_url: string | null;
  checked_on: string | null;
  confirmed: boolean;
}
export interface ComparisonProduct {
  id: string;
  name: string;
  position: number;
  website_url: string | null;
  aff_comparison_facts: ComparisonFact[];
}

/** What still stands between this comparison and being finished, in words. Empty when it is done. */
export function comparisonProblems(products: ComparisonProduct[], ownName: string): string[] {
  const problems: string[] = [];
  const rivals = products.filter((product) => product.position > 0);
  if (!products.some((product) => product.position === 0)) problems.push(`Fill in ${ownName} itself`);
  if (rivals.length < MINIMUM_RIVALS) problems.push(`Add ${MINIMUM_RIVALS - rivals.length} more rival${MINIMUM_RIVALS - rivals.length === 1 ? "" : "s"}`);
  for (const product of [...products].sort((a, b) => a.position - b.position)) {
    const known = product.aff_comparison_facts.filter((fact) => fact.value);
    if (known.length < MINIMUM_KNOWN) problems.push(`${product.name}: fill in at least ${MINIMUM_KNOWN} of the ${CRITERION_KEYS.length} rows (${known.length} so far)`);
    if (known.some((fact) => !fact.source_url)) problems.push(`${product.name}: a fact has no source`);
    const open = known.filter((fact) => !fact.confirmed).length;
    if (open) problems.push(`${product.name}: open the source links and confirm ${open === 1 ? "1 fact" : `${open} facts`}`);
  }
  return problems;
}

const ALIASES: Record<string, Criterion> = {
  "price range": "price_range", price: "price_range", pricing: "price_range", features: "features", "main features": "features", strengths: "strengths",
  strength: "strengths", weaknesses: "weaknesses", weakness: "weaknesses", "best for": "best_for", suits: "best_for", commission: "commission",
};

export interface PastedProduct {
  name: string;
  facts: { criterion: Criterion; value: string; source_url: string; checked_on: string }[];
}

/** Reads "Product | Criterion | Fact | Source" lines. Pasted facts are never confirmed: a person does that. */
export function parseComparison(text: string, today: string): { products: PastedProduct[]; unread: UnreadLine[] } {
  const products = new Map<string, PastedProduct>();
  const unread: UnreadLine[] = [];
  for (const { line, text: raw, cells } of parseTable(text)) {
    if (columnKey(cells[0] ?? "") === "product") continue;
    const refuse = (reason: string) => unread.push({ line, text: raw.slice(0, 200), reason });
    const [name = "", criterionText = "", value = "", sourceText = ""] = cells;
    const criterion = ALIASES[columnKey(criterionText)];
    // A Markdown link, or an address in angle brackets, is reduced to the address.
    const source = /\((https:\/\/[^)\s]+)\)\s*$/.exec(sourceText)?.[1] ?? sourceText.replace(/^<|>$/g, "");
    if (cells.length !== 4) refuse("It needs four parts: product, criterion, fact, source.");
    else if (name.length < 2 || name.length > 120) refuse("The product has no name.");
    else if (!criterion) refuse(`"${criterionText.slice(0, 40)}" is not one of the six criteria.`);
    else if (isBlank(value)) continue; // Unknown stays Unknown.
    else if (!isHttps(source)) refuse("It has no source link starting with https://");
    else {
      const product = products.get(name.toLowerCase()) ?? { name, facts: [] };
      product.facts = [...product.facts.filter((fact) => fact.criterion !== criterion), { criterion, value: value.slice(0, 600), source_url: source, checked_on: today }];
      products.set(name.toLowerCase(), product);
    }
  }
  return { products: [...products.values()], unread };
}
