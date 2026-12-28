import { CANDIDATE_HEADER } from "./candidates";
import { COUNTRIES, LANGUAGES, type ProfileAnswers } from "@/modules/affiliate/wizard/profile";

/**
 * The prompts the app prepares for the ASSISTED steps. The owner runs them in
 * his own assistant and pastes the answer back, so there is no extra cost.
 */
const country = (code?: string) => (code && code !== "OTHER" && COUNTRIES[code]) || "an English-speaking country";

export function nichePrompt(profile: ProfileAnswers, platform: string): string {
  return `I am a beginner starting one independent review and comparison website that earns affiliate commission through ${platform}.

About me
- My readers are in ${country(profile.market)}; the site is in ${(profile.language && profile.language !== "OTHER" && LANGUAGES[profile.language]) || "English"}.
- I have ${profile.hours ?? "a few"} hours each week and a monthly budget of ${profile.budget ?? "0"} ${profile.currency ?? ""}.
- My interests: ${profile.interests ?? "not stated"}.

Suggest 6 niches. Prefer ones where I can write from knowledge, a small new site can compete, and products do not depend on health, income, betting or spiritual claims. Make each niche wide enough to hold several products.

Answer with only this table, one niche on each line:
Niche | Why it suits me, and its main difficulty
Do not state search volumes or earnings: you cannot check them here.`;
}

export function candidatePrompt(): string {
  return `Below is text I copied from an affiliate marketplace. Turn it into a table.

Rules
- Use only figures that appear in the text. If a figure is missing, write Unknown. Never estimate.
- One product on each line. Keep the product names exactly as written.
- Payout is the average commission per sale or conversion. CVR is the conversion rate.

Answer with only this table:
${CANDIDATE_HEADER}

Text:
[PASTE THE MARKETPLACE TEXT HERE]`;
}

export function comparisonPrompt(product: string, salesPage: string | null, market?: string): string {
  return `Search the web and compare "${product}"${salesPage ? ` (${salesPage})` : ""} with 3 to 5 real alternatives that a buyer in ${country(market)} would consider.

For each product, including ${product}, give: Price range, Features, Strengths, Weaknesses, Best for, Commission (what its affiliate programme pays).

Rules
- Every line needs the address of the page where you read the fact, starting with https://. Open the page before you cite it.
- If you cannot find a fact on a page, write Unknown. Never guess.
- Use the product's own site for price and features, and an independent source for weaknesses.
- Write in plain words of your own. Do not copy sentences.
- Do not use the | character inside a fact.

Answer with only these lines:
Product | Criterion | Fact | Source`;
}
