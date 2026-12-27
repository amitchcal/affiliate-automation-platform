/** Step 1: the person's profile (AW-04). */

export const COUNTRIES: Record<string, string> = {
  IN: "India", US: "United States", GB: "United Kingdom", CA: "Canada", AU: "Australia", AE: "United Arab Emirates", SG: "Singapore", OTHER: "Another country",
};
export const LANGUAGES: Record<string, string> = {
  "en-US": "English (American)", "en-GB": "English (British)", hi: "Hindi", bn: "Bengali", OTHER: "Another language",
};
export const CURRENCIES = ["INR", "USD", "GBP"];

/** The only answers this step saves. Anything else a request sends is dropped. */
export const PROFILE_FIELDS = ["country", "market", "language", "budget", "currency", "interests", "hours"] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];
export type ProfileAnswers = Partial<Record<ProfileField, string>>;

export function readProfile(form: { get(name: string): unknown }): ProfileAnswers {
  const answers: ProfileAnswers = {};
  for (const field of PROFILE_FIELDS) {
    const value = String(form.get(field) ?? "").trim().slice(0, 500);
    if (value) answers[field] = value;
  }
  return answers;
}

const wholeNumber = (value: string | undefined, min: number, max: number) =>
  value !== undefined && /^\d{1,9}$/.test(value) && Number(value) >= min && Number(value) <= max;

/** What still has to be answered or corrected, in words. Empty when the step is complete. */
export function profileProblems(answers: ProfileAnswers): string[] {
  const problems: string[] = [];
  if (!answers.country || !Object.hasOwn(COUNTRIES, answers.country)) problems.push("choose your country");
  if (!answers.market || !Object.hasOwn(COUNTRIES, answers.market)) problems.push("choose the country your readers are in");
  if (!answers.language || !Object.hasOwn(LANGUAGES, answers.language)) problems.push("choose a language");
  if (!wholeNumber(answers.budget, 0, 100_000_000)) problems.push("enter a monthly budget as a whole number (0 is fine)");
  if (!answers.currency || !CURRENCIES.includes(answers.currency)) problems.push("choose a currency");
  if (!answers.interests || answers.interests.length < 3) problems.push("name at least one interest");
  if (!wholeNumber(answers.hours, 1, 80)) problems.push("enter the hours you have each week, from 1 to 80");
  return problems;
}
