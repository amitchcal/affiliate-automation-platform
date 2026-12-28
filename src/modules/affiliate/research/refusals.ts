import { MAXIMUM_RIVALS } from "./comparison";

/** The database's refusals (0015) in words a person can act on. */
const REFUSALS: Record<string, string> = {
  research_not_allowed: "Not saved. Only the owner and operators can change the product research.",
  offer_check_found: "This product has a reason to be rejected, so it cannot be approved. Open it in Step 5 of the launch wizard to see which.",
  offer_checks_open: "Answer all four rejection checks for this product first, in Step 5 of the launch wizard.",
  offer_starts_unapproved: "A product cannot be created already approved.",
  offer_terms_missing: "Add the address of the seller's affiliate terms, and choose both risk levels.",
  comparison_needs_approved_offer: "Approve a product in Step 5 first.",
  comparison_full: `Not saved. A comparison holds your product and up to ${MAXIMUM_RIVALS} rivals. Remove a rival first.`,
};

export function researchRefusal(message: string): string | undefined {
  const key = Object.keys(REFUSALS).find((candidate) => message.includes(candidate));
  return key && REFUSALS[key];
}

export function refusalText(error: { message: string; code?: string }): string {
  if (error.code === "42501") return REFUSALS.research_not_allowed;
  const known = researchRefusal(error.message);
  if (!known) console.error("[research] save failed", { code: error.code, message: error.message });
  return known ?? "Not saved. Check your connection and try again.";
}
