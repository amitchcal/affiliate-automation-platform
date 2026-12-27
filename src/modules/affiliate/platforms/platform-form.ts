import { FACT_KEYS, FACTS, RULE_AREAS, RULE_KEYS } from "./platforms";

/** Reads the Add platform form (AW-07) into what save_platform (0014) expects. */

export const GUIDE_ROWS = 8;

export interface PlatformPayload {
  name: string;
  website_url: string | null;
  account_name_label: string;
  needs_live_site: boolean | null;
  active: boolean;
  facts: Record<string, string | null>[];
  rules: Record<string, string | null>[];
  guide: Record<string, string | null>[];
}

const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

export function readPlatformForm(form: { get(name: string): unknown }, today: string): { payload: PlatformPayload; problems: string[] } {
  const problems: string[] = [];
  const text = (name: string, max: number) => String(form.get(name) ?? "").trim().slice(0, max) || null;
  const link = (name: string, label: string) => {
    const value = text(name, 500);
    if (value && !/^https:\/\/\S+$/.test(value)) problems.push(`${label}: the link must start with https://`);
    return value;
  };
  /** A value with its source and date; the value may be blank, which means Unknown. */
  const sourced = (prefix: string, label: string, max: number) => {
    const value = text(`${prefix}_value`, max);
    const source = link(`${prefix}_source`, label);
    const checked = text(`${prefix}_checked`, 10) ?? (value ? today : null);
    if (value && !source) problems.push(`${label}: add the page where you found this, or leave the value blank for Unknown`);
    if (checked && (!isDate(checked) || checked > today)) problems.push(`${label}: the date checked must be today or earlier`);
    return { value, source: value ? source : null, checked: value ? checked : null };
  };

  const name = text("name", 80);
  if (!name || !/[a-z0-9].*[a-z0-9]/i.test(name)) problems.push("Enter the platform's name");
  const facts = FACT_KEYS.map((fact) => {
    const { value, source, checked } = sourced(`fact_${fact}`, FACTS[fact], 300);
    const rating = text(`fact_${fact}_rating`, 1);
    return { fact, value, source_url: source, checked_on: checked, rating: value && rating && /^[0-2]$/.test(rating) ? rating : null, note: text(`fact_${fact}_note`, 400) };
  });
  const rules = RULE_KEYS.map((area) => {
    const { value, source, checked } = sourced(`rule_${area}`, RULE_AREAS[area], 500);
    return { area, rule: value, source_url: source, last_checked: checked };
  });
  const guide = Array.from({ length: GUIDE_ROWS }, (_, index) => ({
    instruction: text(`guide_${index}_instruction`, 500),
    link: link(`guide_${index}_link`, `Guide step ${index + 1}`),
    expect: text(`guide_${index}_expect`, 300),
    common_error: text(`guide_${index}_error`, 400),
  })).filter((row) => row.instruction);
  if (guide.length === 0) problems.push("Write at least one step of the account guide");

  const live = text("needs_live_site", 7);
  return {
    payload: {
      name: name ?? "",
      website_url: link("website_url", "Website"),
      account_name_label: text("account_name_label", 60) ?? "Account name",
      needs_live_site: live === "yes" ? true : live === "no" ? false : null,
      active: form.get("active") !== "no",
      facts, rules, guide,
    },
    problems,
  };
}
