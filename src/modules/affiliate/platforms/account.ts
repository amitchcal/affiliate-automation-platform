/** Step 3: how far a brand's application to a platform has got (AW-06). */

export const ACCOUNT_STATUSES = {
  not_started: "Not started",
  applied: "Applied, waiting for an answer",
  approved: "Approved",
  rejected: "Rejected",
} as const;
export type AccountStatus = keyof typeof ACCOUNT_STATUSES;
export const isAccountStatus = (value: unknown): value is AccountStatus => typeof value === "string" && Object.hasOwn(ACCOUNT_STATUSES, value);

export const REJECTION_REASONS = {
  content: "The site has too little original content",
  trademark: "A brand name or logo was used without permission",
  links: "Links were missing or not set up correctly",
  details: "Account details did not match or were incomplete",
  country: "My country is not accepted",
  other: "Another reason, or no reason was given",
} as const;
export type RejectionReason = keyof typeof REJECTION_REASONS;
export const isRejectionReason = (value: unknown): value is RejectionReason => typeof value === "string" && Object.hasOwn(REJECTION_REASONS, value);

const ADVICE: Record<RejectionReason, string[]> = {
  content: ["Publish at least 10 original, useful pages first. Do not copy the seller's text.", "Make sure every page opens without a password.", "Then apply again if the platform allows it."],
  trademark: ["Remove the brand name from your domain, site name and usernames, and remove any logo you have no permission to use.", "Read the platform's rules below before you apply again."],
  links: ["Check that every site you use is listed in your application.", "Replace old links with ones from your current account, then test each one."],
  details: ["Compare your name, address and payment name on the platform's own page. They must match your official documents.", "Correct them there, never here, and ask the platform's support to look again."],
  country: ["You cannot fix this. Go back to Step 2 and choose a platform that accepts your country.", "Do not use another person's details or a false address: accounts opened that way are closed and their earnings can be kept."],
  other: ["Reply to the platform's email and ask which rule was not met.", "Do not open a second account while you wait: that can count against you."],
};
export const rejectionAdvice = (reason: RejectionReason | null): string[] => ADVICE[reason ?? "other"];

/** The same rule as the database's public_name_is_public (0014), checked first for a friendlier message. */
export function publicNameProblem(value: string): string | null {
  if (value === "") return null;
  if (/@/.test(value)) return "Enter the public account name only, not an email address.";
  if (/\d{7,}/.test(value) || /^[a-z]{5}\d{4}[a-z]$/i.test(value) || /^(api|sk|pk|key|dev|clerk)[-_]/i.test(value)) {
    return "That looks like a private number or key. Never enter one here. Enter only the public name shown in your links.";
  }
  if (!/^[A-Za-z0-9._-]{2,40}$/.test(value)) return "The account name can use letters, numbers, dots, dashes and underscores only, from 2 to 40 characters.";
  return null;
}
