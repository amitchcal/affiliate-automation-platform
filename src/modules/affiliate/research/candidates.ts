import { METRICS, type MetricKey } from "./factors";
import { columnKey, isBlank, isHttps, parseTable, readNumber } from "./table";

/** Step 4: turns pasted marketplace figures into candidates (AW-08). */

type Column = "name" | "seller_ref" | "sales_page_url" | "epc" | "conversion_rate" | MetricKey;

const COLUMNS: Record<string, Column> = Object.fromEntries(
  (
    [
      ["name", ["name", "product", "product name", "offer", "offer name", "title"]],
      ["seller_ref", ["seller", "vendor", "seller id", "vendor id", "nickname", "seller nickname"]],
      ["sales_page_url", ["sales page", "url", "link", "website", "page"]],
      ["gravity", ["gravity", "gravity score", "grav"]],
      ["payout", ["payout", "avg conversion", "avg per conversion", "avg sale", "avg per sale", "average commission per sale", "commission per sale", "earnings per sale"]],
      ["epc", ["epc", "earnings per click"]],
      ["conversion_rate", ["cvr", "conversion rate", "conversion %", "cvr %"]],
      ["refund_rate", ["refund rate", "refunds", "refund", "refund rate %"]],
      ["recurring", ["recurring", "rebill", "repeat commission"]],
      ["cookie_days", ["cookie", "cookie days", "cookie period"]],
    ] as [Column, string[]][]
  ).flatMap(([column, names]) => names.map((name) => [name, column])),
);

export const CANDIDATE_HEADER = "Name | Seller | Gravity | Payout | EPC | CVR | Recurring | Sales page";
export const MAX_CANDIDATES = 50;

export interface Candidate {
  name: string;
  seller_ref?: string;
  sales_page_url?: string;
  facts: Partial<Record<MetricKey, string>>;
  market?: Record<string, string>;
}
export interface UnreadLine {
  line: number;
  text: string;
  reason: string;
}

const MARKET = ["payout", "epc", "conversion_rate", "gravity", "refund_rate", "recurring"] as const;

/** Checks one product's fields. Returns the candidate, or why it cannot be used. */
export function readCandidate(fields: Partial<Record<Column, string>>): Candidate | string {
  const name = (fields.name ?? "").replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 120) return "The product has no name, or the name is too long.";
  const candidate: Candidate = { name, facts: {} };
  const market: Record<string, string> = {};
  if (!isBlank(fields.seller_ref)) candidate.seller_ref = fields.seller_ref!.trim().slice(0, 80);
  if (!isBlank(fields.sales_page_url)) {
    if (!isHttps(fields.sales_page_url!.trim())) return "The sales page address must start with https://";
    candidate.sales_page_url = fields.sales_page_url!.trim();
  }
  for (const [key, cell] of Object.entries(fields) as [Column, string][]) {
    if (["name", "seller_ref", "sales_page_url"].includes(key) || isBlank(cell)) continue;
    let value: number | undefined;
    if (key === "recurring") value = /^(yes|y|true|1)$/i.test(cell.trim()) ? 1 : /^(no|n|false|0)$/i.test(cell.trim()) ? 0 : undefined;
    else value = readNumber(cell);
    const label = key === "epc" ? "EPC" : key === "conversion_rate" ? "Conversion rate" : METRICS[key as MetricKey].label;
    if (value === undefined) return `"${cell.trim().slice(0, 40)}" is not a figure for ${label}.`;
    const range = key === "epc" ? { min: 0, max: 100_000 } : key === "conversion_rate" ? { min: 0, max: 100 } : METRICS[key as MetricKey];
    if (value < range.min || value > range.max) return `${label} must be between ${range.min} and ${range.max}.`;
    if (key !== "epc" && key !== "conversion_rate") candidate.facts[key as MetricKey] = String(value);
    if ((MARKET as readonly string[]).includes(key)) market[key] = key === "recurring" ? String(value === 1) : String(value);
  }
  if (Object.keys(market).length) candidate.market = market;
  return candidate;
}

export function parseCandidates(text: string): { candidates: Candidate[]; unread: UnreadLine[]; problem?: string } {
  const [header, ...lines] = parseTable(text);
  if (!header) return { candidates: [], unread: [], problem: "Paste at least one product." };
  const columns = header.cells.map((cell) => COLUMNS[columnKey(cell)]);
  if (!columns.includes("name")) {
    return { candidates: [], unread: [], problem: `The first line must name the columns, for example: ${CANDIDATE_HEADER}` };
  }
  const candidates = new Map<string, Candidate>();
  const unread: UnreadLine[] = [];
  for (const { line, text: raw, cells } of lines) {
    const refuse = (reason: string) => unread.push({ line, text: raw.slice(0, 200), reason });
    if (cells.length !== columns.length) {
      refuse(`It has ${cells.length} columns; the first line has ${columns.length}.`);
      continue;
    }
    if (candidates.size >= MAX_CANDIDATES) {
      refuse(`Only ${MAX_CANDIDATES} products can be added at once.`);
      continue;
    }
    const fields: Partial<Record<Column, string>> = {};
    columns.forEach((column, index) => {
      if (column) fields[column] = cells[index];
    });
    const result = readCandidate(fields);
    if (typeof result === "string") refuse(result);
    else if (candidates.has(result.name.toLowerCase())) refuse("The same product is listed twice in this paste.");
    else candidates.set(result.name.toLowerCase(), result);
  }
  return { candidates: [...candidates.values()], unread };
}
