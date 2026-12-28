import { describe, expect, it } from "vitest";
import { parseCandidates } from "./candidates";
import { comparisonProblems, parseComparison, type ComparisonProduct, type Criterion } from "./comparison";
import { CHECK_KEYS, FACTOR_KEYS, METRIC_KEYS, type CheckResult } from "./factors";
import { readChecks, readComparisonProduct, readFacts, readWeights } from "./forms";
import { refusalText, researchRefusal } from "./refusals";
import { nicheWarnings, parseNiches } from "./niches";
import { candidatePrompt, comparisonPrompt, nichePrompt } from "./prompts";
import { DEFAULT_SEARCH_CONFIG, explainSearch, nextToFind, rank, scoreForSearch, type Checks, type Facts } from "./search-score";
import { parseTable, readNumber } from "./table";

const allChecks = (result: CheckResult): Checks => Object.fromEntries(CHECK_KEYS.map((key) => [key, result]));
const best: Facts = Object.fromEntries(METRIC_KEYS.map((key) => [key, DEFAULT_SEARCH_CONFIG.scales[key].full]));
const worst: Facts = Object.fromEntries(METRIC_KEYS.map((key) => [key, DEFAULT_SEARCH_CONFIG.scales[key].zero]));

describe("AW-09: search score", () => {
  it("has the owner's eight weights, totalling 100, and scores 0 to 100", () => {
    expect(FACTOR_KEYS.map((key) => DEFAULT_SEARCH_CONFIG.weights[key])).toEqual([20, 20, 15, 15, 10, 10, 5, 5]);
    expect(scoreForSearch(best, allChecks("clear"))).toMatchObject({ score: 100, low: 100, high: 100, confidence: 100, verdict: "ready" });
    expect(scoreForSearch(worst, allChecks("clear"))).toMatchObject({ score: 0, confidence: 100, verdict: "weak" });
  });

  it("one good figure is not a recommendation: C3 in the plan", () => {
    const result = scoreForSearch({ payout: 60 }, allChecks("clear"));
    expect(result).toMatchObject({ score: 100, low: 20, high: 100, confidence: 20, verdict: "not_enough" });
    expect(result.metrics.filter((item) => item.reason.startsWith("Unknown"))).toHaveLength(METRIC_KEYS.length - 1);
  });

  it("nothing outweighs a reason to reject: C4 in the plan", () => {
    expect(scoreForSearch(best, { ...allChecks("clear"), complaints: "found" })).toMatchObject({ score: 100, verdict: "rejected", found: ["complaints"] });
  });

  it("an unanswered check stops approval, and a missing one counts as unanswered", () => {
    expect(scoreForSearch(best, {}).verdict).toBe("checks_open");
    expect(scoreForSearch(best, { ...allChecks("clear"), counterfeit: "unknown" }).open).toEqual(["counterfeit"]);
  });

  it("a real zero is a figure, not an Unknown", () => {
    const result = scoreForSearch({ refund_rate: 0, gravity: 0 }, {});
    expect(result.metrics.find((item) => item.metric === "refund_rate")?.score).toBe(100);
    expect(result.metrics.find((item) => item.metric === "gravity")?.score).toBe(0);
    expect(result.confidence).toBe(25);
  });

  it("can reach the 60% needed from free sources alone", () => {
    const { monthly_searches: _a, refund_rate: _b, trend_change: _c, ...free } = best;
    expect(scoreForSearch(free, allChecks("clear"))).toMatchObject({ confidence: 65, verdict: "ready" });
  });

  it("follows the configured weights", () => {
    const weights = { ...DEFAULT_SEARCH_CONFIG.weights, commission: 0, demand: 40 };
    expect(scoreForSearch({ payout: 60 }, {}, { ...DEFAULT_SEARCH_CONFIG, weights }).confidence).toBe(0);
  });

  it("ranks what can be approved first, and says what to find next", () => {
    const items = [
      { id: "rejected", result: scoreForSearch(best, allChecks("found")) },
      { id: "thin", result: scoreForSearch({ payout: 60 }, {}) },
      { id: "ready", result: scoreForSearch({ ...best, payout: 20 }, allChecks("clear")) },
    ];
    expect(rank(items).map((item) => item.id)).toEqual(["ready", "thin", "rejected"]);
    expect(nextToFind(items[1].result)).toBe("strong_results");
    expect(explainSearch(items[2].result)).toMatch(/^Scores 87 out of 100 for search traffic, on 100% of the information\. /);
  });
});

describe("AW-08: pasted products", () => {
  const read = (text: string) => parseCandidates(text);

  it("reads a spreadsheet, a Markdown table and CSV alike", () => {
    const tabs = "Name\tGravity\tAvg $/Conversion\nInstaDoodle\t20.6\t$39.74";
    const bars = "| Name | Gravity | Avg $/Conversion |\n| --- | --- | --- |\n| InstaDoodle | 20.6 | $39.74 |";
    const commas = 'Name,Gravity,Avg $/Conversion\n"InstaDoodle",20.6,$39.74';
    for (const text of [tabs, bars, commas]) {
      expect(read(text), text).toEqual({ candidates: [{ name: "InstaDoodle", facts: { gravity: "20.6", payout: "39.74" }, market: { gravity: "20.6", payout: "39.74" } }], unread: [] });
    }
  });

  it("lists every line it cannot use, with its number and reason, and keeps the rest", () => {
    const { candidates, unread } = read("Name | Gravity | Refund rate\nGood | 10 | 5%\nBad figure | lots | 5%\nShort | 10\nToo high | 10 | 140%\ngood | 11 | 5%\n | 3 | 4%");
    expect(candidates.map((c) => c.name)).toEqual(["Good"]);
    expect(unread.map((u) => u.line)).toEqual([3, 4, 5, 6, 7]);
    expect(unread[0].reason).toContain('"lots" is not a figure for ClickBank gravity');
    expect(candidates.length + unread.length).toBe(6);
  });

  it("leaves Unknown and blank figures out rather than calling them zero", () => {
    expect(read("Name | Gravity | Payout\nA product | Unknown | -").candidates[0].facts).toEqual({});
    expect(read("Name | Gravity\nA product | 0").candidates[0].facts).toEqual({ gravity: "0" });
  });

  it("asks for a header instead of guessing what the columns are", () => {
    expect(read("InstaDoodle | 20.6").problem).toContain("The first line must name the columns");
    expect(read("  ").problem).toBeTruthy();
  });

  it("refuses an address that is not https", () => {
    expect(read("Name | Link\nX product | javascript:alert(1)").unread[0].reason).toContain("https://");
  });

  it("reads numbers strictly", () => {
    expect(["$1,234.50", "3.02%", "60 days", "1,00,000", "-5"].map(readNumber)).toEqual([1234.5, 3.02, 60, 100000, -5]);
    expect(["about 5", "5-10", "", "1e9"].map(readNumber)).toEqual([undefined, undefined, undefined, undefined]);
    expect(parseTable('a,"b, c"')[0].cells).toEqual(["a", "b, c"]);
  });
});

describe("AW-08: niches", () => {
  it("reads ideas and drops the header", () => {
    expect(parseNiches("Niche | Why\n1. Desk software | You know it\nDog training | You like it")).toEqual([
      { niche: "Desk software", why: "You know it" }, { niche: "Dog training", why: "You like it" },
    ]);
  });
  it("warns about risky niches only", () => {
    expect(nicheWarnings("Weight loss for busy people")).toHaveLength(1);
    expect(nicheWarnings("Forex trading tools")).toHaveLength(1);
    for (const safe of ["Video making software", "Dog training", "Password managers", "Update and backup tools"]) expect(nicheWarnings(safe), safe).toEqual([]);
  });
});

describe("AW-10: comparison", () => {
  const product = (name: string, position: number, known = 4, confirmed = true): ComparisonProduct => ({
    id: name, name, position, website_url: null,
    aff_comparison_facts: (["price_range", "features", "strengths", "weaknesses", "best_for", "commission"] as Criterion[]).slice(0, known)
      .map((criterion) => ({ criterion, value: "x", source_url: "https://x.example", checked_on: "2026-12-28", confirmed })),
  });
  const full = [product("Own", 0), product("A", 1), product("B", 2), product("C", 3)];

  it("is finished with three rivals, four sourced facts each, all confirmed", () => {
    expect(comparisonProblems(full, "Own")).toEqual([]);
  });
  it("names what is missing", () => {
    expect(comparisonProblems(full.slice(0, 3), "Own")).toEqual(["Add 1 more rival"]);
    expect(comparisonProblems(full.slice(1), "Own")).toEqual(["Fill in Own itself"]);
    expect(comparisonProblems([...full.slice(0, 3), product("C", 3, 3)], "Own")[0]).toContain("C: fill in at least 4");
    expect(comparisonProblems([...full.slice(0, 3), product("C", 3, 4, false)], "Own")).toEqual(["C: open the source links and confirm 4 facts"]);
    const unsourced = product("C", 3);
    unsourced.aff_comparison_facts[0].source_url = null;
    expect(comparisonProblems([...full.slice(0, 3), unsourced], "Own")).toEqual(["C: a fact has no source"]);
  });
  it("reads pasted facts, never as confirmed, and lists lines without a source", () => {
    const { products, unread } = parseComparison(
      "Product | Criterion | Fact | Source\nDoodly | Best for | Teachers | [site](https://doodly.example/x)\nDoodly | Price | Unknown | -\nDoodly | Features | Draws | nowhere\nDoodly | Colour | Red | https://a.example", "2026-12-28");
    expect(products).toEqual([{ name: "Doodly", facts: [{ criterion: "best_for", value: "Teachers", source_url: "https://doodly.example/x", checked_on: "2026-12-28" }] }]);
    expect(unread.map((u) => u.line)).toEqual([4, 5]);
  });
});

describe("prepared prompts", () => {
  it("carry the profile, forbid guessing, and ask for the format the app reads", () => {
    const niche = nichePrompt({ market: "US", language: "en-US", hours: "5", budget: "2000", currency: "INR", interests: "dogs" }, "ClickBank");
    expect(niche).toContain("United States");
    expect(niche).toContain("dogs");
    expect(candidatePrompt()).toContain("Never estimate");
    expect(comparisonPrompt("InstaDoodle", null, "US")).toContain("Never guess");
    expect(parseCandidates(`${candidatePrompt().match(/Name \|.*/)![0]}\nX product | s | 1 | 2 | 3 | 4 | yes | https://x.example`).unread).toEqual([]);
  });
});

describe("forms", () => {
  const form = (fields: Record<string, string>) => new Map(Object.entries(fields));
  const source = (key: string) => ({ [`${key}_source`]: "https://a.example", [`${key}_checked`]: "2026-12-28" });

  it("a figure needs a source and a real date, and blank means Unknown", () => {
    const today = "2026-12-28";
    expect(readFacts(form({ payout_value: "$45", ...source("payout") }), today)).toMatchObject({ problems: [] });
    expect(readFacts(form({ payout_value: "$45", ...source("payout") }), today).rows.find((r) => r.metric === "payout")?.value).toBe(45);
    expect(readFacts(form({ payout_source: "https://a.example" }), today).rows.every((r) => r.value === null && r.source_url === null)).toBe(true);
    for (const bad of [{ payout_value: "45" }, { payout_value: "about 45", ...source("payout") }, { payout_value: "45", ...source("payout"), payout_checked: "2026-12-29" }, { buyer_rating_value: "6", ...source("buyer_rating") }]) {
      expect(readFacts(form(bad as Record<string, string>), today).problems, JSON.stringify(bad)).toHaveLength(1);
    }
  });
  it("a check without an answer stays open, and an answer needs a page", () => {
    expect(readChecks(form({}), "2026-12-28").rows.every((r) => r.result === "unknown")).toBe(true);
    expect(readChecks(form({ complaints_result: "clear" }), "2026-12-28").problems).toHaveLength(1);
    expect(readChecks(form({ complaints_result: "found", ...source("complaints") }), "2026-12-28").rows[3].result).toBe("found");
  });
  it("weights total 100", () => {
    const weights = Object.fromEntries(FACTOR_KEYS.map((key) => [`weight_${key}`, String(DEFAULT_SEARCH_CONFIG.weights[key])]));
    expect(readWeights(form(weights)).problems).toEqual([]);
    expect(readWeights(form({ ...weights, weight_demand: "25" })).problems[0]).toContain("total 105");
    expect(readWeights(form({ ...weights, weight_demand: "-5" })).problems).toHaveLength(1);
  });
  it("an Unknown comparison fact is never confirmed", () => {
    const { facts, problems } = readComparisonProduct(form({ name: "Doodly", features_confirmed: "yes", strengths_value: "Fast", strengths_source: "https://a.example", strengths_confirmed: "yes" }), "2026-12-28");
    expect(problems).toEqual([]);
    expect(facts.filter((f) => f.confirmed).map((f) => f.criterion)).toEqual(["strengths"]);
  });
  it("explains the database's refusals", () => {
    expect(researchRefusal("offer_checks_open")).toContain("four rejection checks");
    expect(researchRefusal("something else")).toBeUndefined();
    expect(refusalText({ code: "42501", message: "new row violates row-level security policy" })).toContain("Only the owner and operators");
  });
});
