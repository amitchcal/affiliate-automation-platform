import { describe, expect, it } from "vitest";
import { isAccountStatus, publicNameProblem, REJECTION_REASONS, rejectionAdvice, type RejectionReason } from "./account";
import { readPlatformForm } from "./platform-form";
import { FACT_KEYS, platformRefusal, type FactKey, type Platform } from "./platforms";
import { FACT_WEIGHTS, reasons, recommend, scorePlatform } from "./recommend";

const platform = (name: string, ratings: Partial<Record<FactKey, number>>, extra: Partial<Platform> = {}): Platform => ({
  id: name, key: name, name, adapter: "manual", website_url: null, account_name_label: "Account name",
  needs_live_site: false, suggested: true, active: true, aff_platform_rules: [], aff_platform_capabilities: [], aff_platform_guide: [],
  aff_platform_facts: FACT_KEYS.map((fact) => ({
    fact, value: fact in ratings ? "known" : null, rating: ratings[fact] ?? null, source_url: null, checked_on: null, note: null,
  })),
  ...extra,
});
const all = (rating: number) => Object.fromEntries(FACT_KEYS.map((key) => [key, rating]));

describe("AW-05: platform recommendation", () => {
  it("weights total 100", () => {
    expect(Object.values(FACT_WEIGHTS).reduce((a, b) => a + b)).toBe(100);
  });

  it("recommends the better platform, with reasons", () => {
    const { best, others } = recommend([platform("Hard", all(0)), platform("Easy", { ...all(2), api_access: 0 })], "IN");
    expect(best?.platform.name).toBe("Easy");
    expect(others.map((o) => o.platform.name)).toEqual(["Hard"]);
    expect(reasons(best!).join(" ")).toContain("Harder for a beginner on: automatic connection.");
  });

  it("never recommends a platform on too little: one good fact is not a perfect score to act on", () => {
    const thin = scorePlatform(platform("Thin", { commission: 2 }), "IN");
    expect(thin).toMatchObject({ score: 100, confidence: 15, enough: false });
    expect(recommend([platform("Thin", { commission: 2 })], "IN").best).toBeNull();
    expect(recommend([platform("Thin", { commission: 2 }), platform("Known", all(1))], "IN").best?.platform.name).toBe("Known");
  });

  it("an Unknown lowers confidence and is named", () => {
    const { payout_india: _, ...rest } = all(1) as Record<FactKey, number>;
    const result = scorePlatform(platform("P", rest), "IN");
    expect(result).toMatchObject({ score: 50, confidence: 80, unknown: ["payout_india"] });
    // Not counted for someone who is not paid in India.
    expect(scorePlatform(platform("P", rest), "US")).toMatchObject({ confidence: 100, unknown: [] });
  });

  it("leaves out switched-off and by-hand-only platforms", () => {
    expect(recommend([platform("Off", all(2), { active: false }), platform("Hand", all(2), { suggested: false })], "IN")).toEqual({ best: null, others: [] });
  });
});

describe("AW-06: account status", () => {
  it("accepts the four statuses only", () => {
    expect(["not_started", "applied", "approved", "rejected"].every(isAccountStatus)).toBe(true);
    expect(isAccountStatus("toString")).toBe(false);
    expect(isAccountStatus("open")).toBe(false);
  });
  it("has advice for every rejection reason", () => {
    for (const reason of Object.keys(REJECTION_REASONS)) expect(rejectionAdvice(reason as RejectionReason).length).toBeGreaterThan(0);
    expect(rejectionAdvice(null)).toEqual(rejectionAdvice("other"));
  });
  it("refuses anything that looks private", () => {
    for (const value of ["me@x.com", "123456789012", "ABCDE1234F", "API-XYZ", "two words"]) expect(publicNameProblem(value), value).not.toBeNull();
    for (const value of ["", "vividham", "mystore-20"]) expect(publicNameProblem(value), value).toBeNull();
  });
});

describe("AW-07: Add platform form", () => {
  const read = (fields: Record<string, string>) => readPlatformForm(new Map(Object.entries(fields)), "2026-12-27");
  const valid = { name: "Digi Net", guide_0_instruction: "Open the site" };

  it("needs only a name and one guide step; everything else becomes Unknown", () => {
    const { payload, problems } = read(valid);
    expect(problems).toEqual([]);
    expect(payload.needs_live_site).toBeNull();
    expect(payload.facts).toHaveLength(6);
    expect(payload.rules).toHaveLength(7);
    expect(payload.facts.every((fact) => fact.value === null && fact.rating === null)).toBe(true);
  });
  it("refuses a figure without its source, and a source that is not https", () => {
    expect(read({ ...valid, fact_commission_value: "10%" }).problems.join()).toContain("Commission: add the page");
    expect(read({ ...valid, fact_commission_value: "10%", fact_commission_source: "javascript:alert(1)" }).problems.join()).toContain("https://");
  });
  it("fills today's date, refuses a future one, and keeps no rating for an Unknown", () => {
    const sourced = { ...valid, fact_commission_value: "10%", fact_commission_source: "https://x.example" };
    expect(read(sourced).payload.facts.find((f) => f.fact === "commission")?.checked_on).toBe("2026-12-27");
    expect(read({ ...sourced, fact_commission_checked: "2027-01-01" }).problems.join()).toContain("today or earlier");
    expect(read({ ...valid, fact_commission_rating: "2" }).payload.facts.find((f) => f.fact === "commission")?.rating).toBeNull();
  });
  it("never shows database wording", () => {
    expect(platformRefusal("platform_exists")).toContain("already exists");
    expect(platformRefusal('new row violates "x"')).not.toContain("violates");
  });
});
