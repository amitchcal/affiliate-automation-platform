import { describe, expect, it } from "vitest";
import { profileProblems, readProfile } from "./profile";
import { AFFILIATE_STEPS, stepsFor } from "./steps";

describe("the affiliate launch path", () => {
  it("has 12 steps, each waiting only for earlier ones", () => {
    expect(AFFILIATE_STEPS).toHaveLength(12);
    AFFILIATE_STEPS.forEach((step, index) => {
      const earlier = AFFILIATE_STEPS.slice(0, index).map((s) => s.key);
      expect(step.requires.every((key) => earlier.includes(key)), step.key).toBe(true);
    });
  });
  it("moves the account after publishing only when a live site is needed and there is no account yet", () => {
    const keys = (choice: Parameters<typeof stepsFor>[0]) => stepsFor(choice).map((step) => step.key);
    const usual = AFFILIATE_STEPS.map((step) => step.key);
    expect(keys({ needsLiveSite: true, hasAccount: false }).indexOf("account")).toBe(9);
    expect(keys({ needsLiveSite: true, hasAccount: false })[8]).toBe("publish");
    for (const choice of [null, { needsLiveSite: true, hasAccount: true }, { needsLiveSite: false, hasAccount: false }, { needsLiveSite: null, hasAccount: false }]) {
      expect(keys(choice)).toEqual(usual);
    }
  });
});

describe("AW-04: profile", () => {
  const full = { country: "IN", market: "US", language: "en-US", budget: "0", currency: "INR", interests: "AI tools", hours: "5" };
  it("is complete with the seven answers, and a budget of 0 is an answer", () => {
    expect(profileProblems(full)).toEqual([]);
  });
  it("names each thing missing or wrong", () => {
    expect(profileProblems({})).toHaveLength(7);
    expect(profileProblems({ ...full, hours: "0" })).toHaveLength(1);
    expect(profileProblems({ ...full, budget: "-5" })).toHaveLength(1);
    expect(profileProblems({ ...full, country: "toString" })).toHaveLength(1);
  });
  it("saves only its own fields", () => {
    const sent = new Map(Object.entries({ ...full, password: "secret", pan: "ABCDE1234F" }));
    expect(readProfile(sent)).toEqual(full);
  });
});
