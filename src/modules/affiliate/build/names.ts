import { normaliseHost } from "@/core/domains/host";
import type { UnreadLine } from "@/modules/affiliate/research/candidates";
import { columnKey, parseTable } from "@/modules/affiliate/research/table";

/** Step 7: brand names that fit a niche and do not lean on anyone else's name (AW-11). */

export interface NameIdea {
  name: string;
  domain: string;
  reason?: string;
}

export function readName(name: string, domainText: string, reason = ""): NameIdea | string {
  const clean = name.replace(/\s+/g, " ").trim();
  if (clean.length < 2 || clean.length > 40) return "The name must have 2 to 40 characters.";
  const host = normaliseHost(domainText.trim().replace(/^https?:\/\//i, "").replace(/\/$/, "").replace(/^www\./i, ""));
  if (!host.ok) return `"${domainText.trim().slice(0, 60)}" is not a domain name such as example.com.`;
  return { name: clean, domain: host.host, ...(reason.trim() ? { reason: reason.trim().slice(0, 300) } : {}) };
}

export function parseNames(text: string): { ideas: NameIdea[]; unread: UnreadLine[] } {
  const ideas = new Map<string, NameIdea>();
  const unread: UnreadLine[] = [];
  for (const { line, text: raw, cells } of parseTable(text)) {
    if (columnKey(cells[0] ?? "") === "name") continue;
    const result = cells.length < 2 ? "It needs a name and a domain." : readName((cells[0] ?? "").replace(/^\d+[.)]\s*/, ""), cells[1] ?? "", cells[2]);
    if (typeof result === "string") unread.push({ line, text: raw.slice(0, 200), reason: result });
    else if (ideas.size < 20) ideas.set(result.domain, result);
  }
  return { ideas: [...ideas.values()], unread };
}

const letters = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");

/** How many letters must change to turn one word into the other. */
export function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = row;
  }
  return previous[b.length];
}

/** Whether a name contains another one, or a near misspelling of it. Very short names are matched whole only. */
export function resembles(candidate: string, other: string): boolean {
  const name = letters(candidate);
  const known = letters(other);
  if (known.length < 3) return false;
  if (known.length < 5) return name === known;
  if (name.includes(known)) return true;
  const allowed = known.length >= 9 ? 2 : 1;
  for (let size = known.length - 1; size <= known.length + 1; size++) {
    for (let start = 0; start + size <= name.length; start++) {
      if (distance(name.slice(start, start + size), known) <= allowed) return true;
    }
    if (size > name.length && distance(name, known) <= allowed) return true;
  }
  return false;
}

/** Brands a beginner's name is most likely to brush against. A first look, not a trademark search. */
export const FAMOUS = [
  "Google", "YouTube", "Amazon", "Apple", "iPhone", "Microsoft", "Windows", "Adobe", "Photoshop", "Canva", "Shopify", "Facebook", "Instagram",
  "WhatsApp", "TikTok", "Pinterest", "LinkedIn", "Netflix", "Disney", "Spotify", "Samsung", "Sony", "Nike", "Adidas", "Tesla", "Toyota", "Walmart",
  "Target", "Costco", "eBay", "Etsy", "PayPal", "Stripe", "Zoom", "Slack", "Notion", "Trello", "Dropbox", "WordPress", "Wirecutter", "TechRadar",
  "Forbes", "Healthline", "WebMD", "Trustpilot", "ChatGPT", "OpenAI", "Claude", "Nestle", "Purina", "Petco", "Chewy", "Lego", "Barbie", "Nintendo", "PlayStation",
];

export interface Similarity {
  /** Refused: the product, its seller, a rival or a platform. */
  blocked: string[];
  /** Warned about: a famous brand or another product considered. */
  similar: string[];
}

export function similarity(idea: { name: string; domain: string }, protectedNames: string[], others: string[] = []): Similarity {
  const label = idea.domain.split(".").slice(0, -1).join("");
  const matches = (names: string[]) => [...new Set(names.filter((name) => name && (resembles(label, name) || resembles(idea.name, name))))];
  const blocked = matches(protectedNames);
  return { blocked, similar: matches([...others, ...FAMOUS]).filter((name) => !blocked.includes(name)) };
}

export function namePrompt(niche: string, avoid: string[], market: string): string {
  return `Suggest 10 original names for an independent review and guide website about "${niche}", for readers in ${market}.

Rules
- The name must suit the whole niche, not one product, so the site can grow.
- Do not use, shorten or misspell any of these names: ${avoid.join(", ") || "none"}.
- Avoid names close to any brand you know. Avoid "best", "top", "official", "deals" and "cheap".
- Two short words that are easy to spell when heard. No hyphens or numbers in the domain.
- Suggest a .com domain for each. You cannot check here whether it is free, so do not say that it is.

Answer with only this table, one name on each line:
Name | Domain | Why it suits the niche`;
}
