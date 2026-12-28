import { columnKey, parseTable } from "./table";

/** Step 4's niche ideas (AW-08, O-01). Ideas only: they are opinions, and shown as such. */
export interface NicheIdea {
  niche: string;
  why: string;
}

export function parseNiches(text: string): NicheIdea[] {
  const lines = parseTable(text).filter(({ cells }) => columnKey(cells[0] ?? "") !== "niche");
  return lines
    .map(({ cells }) => ({ niche: (cells[0] ?? "").replace(/^\d+[.)]\s*/, "").slice(0, 80).trim(), why: (cells[1] ?? "").slice(0, 300).trim() }))
    .filter(({ niche }) => niche.length >= 3)
    .slice(0, 10);
}

const RISKS: [RegExp, string][] = [
  [/\b(health|weight|diet|supplement\w*|keto|diabet\w*|blood|pain|sleep|detox|anti[- ]?ag(e|ing)|testosterone|medic\w*|cure\w*|prostate|hearing|vision)\b/i, "Health products often make claims the seller cannot prove, which can cost you your account."],
  [/\b(make money|income|crypto\w*|forex|trading|invest\w*|loans?|bet(ting)?|gambl\w*|casino|lott(o|ery)|wealth|money)\b/i, "Money and betting products often promise results nobody can prove, and Google holds such pages to a higher standard."],
  [/\b(psychic\w*|astrolog\w*|tarot|manifest\w*|soulmate\w*|spiritual\w*|numerolog\w*)\b/i, "Spiritual products rest on claims that cannot be checked."],
  [/\b(survival|weapon\w*|guns?|ammo|prepper\w*|vap(e|ing)|adult|dating)\b/i, "Advertising platforms and some payment providers restrict this subject."],
];
export const nicheWarnings = (niche: string): string[] => RISKS.filter(([pattern]) => pattern.test(niche)).map(([, warning]) => warning);
