import { moveAfter, type WizardStep } from "@/core/wizard/wizard";

/**
 * The affiliate launch path (AW-01). Steps 4 to 12 are listed so the whole
 * journey is visible, and are built in later phases.
 */
export const AFFILIATE_STEPS: WizardStep[] = [
  { key: "profile", title: "Your profile", summary: "Where you are, who you want to reach, and the time and money you have.", modes: ["auto"], requires: [] },
  { key: "platform", title: "Affiliate platform", summary: "Choose the network whose products you will promote.", modes: ["auto", "guided"], requires: ["profile"] },
  { key: "account", title: "Your account", summary: "Open the account on the platform's own site and record how it went.", modes: ["guided"], requires: ["platform"] },
  { key: "discovery", title: "Find products", summary: "Choose a niche and list candidate products.", modes: ["assisted", "guided"], requires: ["platform"], comingLater: true },
  { key: "scoring", title: "Score products", summary: "Rank the candidates and approve one.", modes: ["auto", "assisted"], requires: ["discovery"], comingLater: true },
  { key: "comparison", title: "Compare with rivals", summary: "Set the chosen product beside three to five real rivals.", modes: ["assisted", "guided"], requires: ["scoring"], comingLater: true },
  { key: "brand", title: "Brand and domain", summary: "Choose a name for the niche and buy its domain.", modes: ["assisted", "guided"], requires: ["comparison"], comingLater: true },
  { key: "site", title: "Build the site", summary: "Prepare the review, comparison, guides and legal pages.", modes: ["assisted", "guided"], requires: ["brand"], comingLater: true },
  { key: "compliance", title: "Compliance check", summary: "Check every page against the platform's rules.", modes: ["auto"], requires: ["site"], comingLater: true },
  { key: "publish", title: "Publish", summary: "Approve the site and put it on your domain.", modes: ["auto", "guided"], requires: ["compliance"], comingLater: true },
  { key: "seo", title: "Search plan", summary: "Keywords, checks and a 90-day content calendar.", modes: ["assisted", "guided"], requires: ["publish"], comingLater: true },
  { key: "tracking", title: "Track results", summary: "Clicks, sales, refunds and what to do next.", modes: ["auto", "assisted"], requires: ["publish"], comingLater: true },
];

/**
 * The steps in this brand's order. A platform that wants a live site before it
 * approves anyone puts the account step after publishing, unless the person
 * already has an account there.
 */
export function stepsFor(choice: { needsLiveSite: boolean | null; hasAccount: boolean } | null): WizardStep[] {
  return choice?.needsLiveSite && !choice.hasAccount ? moveAfter(AFFILIATE_STEPS, "account", "publish") : AFFILIATE_STEPS;
}
