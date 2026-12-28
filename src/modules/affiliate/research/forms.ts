import { CRITERIA, CRITERION_KEYS, type Criterion } from "./comparison";
import { CHECK_KEYS, CHECKS, METRIC_KEYS, METRICS, FACTOR_KEYS, FACTORS, type CheckKey, type CheckResult, type FactorKey, type MetricKey } from "./factors";
import { isHttps, readNumber } from "./table";

/** Reads the forms of Steps 4 to 6. Each returns the rows to save and every problem in words. */
export interface FormLike {
  get(name: string): unknown;
}
const field = (form: FormLike, name: string) => String(form.get(name) ?? "").trim();

/** A source must be a page on the web, checked on a real day that is not in the future. */
export function sourceProblem(source: string, checked: string, today: string): string | undefined {
  if (!isHttps(source)) return "add the page where you found it, starting with https://";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(checked) || Number.isNaN(Date.parse(checked))) return "add the date you checked it";
  if (checked > today) return "the date checked is in the future";
  return undefined;
}

export interface FactInput {
  metric: MetricKey;
  value: number | null;
  source_url: string | null;
  checked_on: string | null;
}

/** Blank means Unknown, and clears what was there. */
export function readFacts(form: FormLike, today: string): { rows: FactInput[]; problems: string[] } {
  const problems: string[] = [];
  const rows = METRIC_KEYS.map((metric): FactInput => {
    const typed = field(form, `${metric}_value`);
    if (!typed) return { metric, value: null, source_url: null, checked_on: null };
    const { label, min, max } = METRICS[metric];
    const value = readNumber(typed);
    const source = field(form, `${metric}_source`);
    const checked = field(form, `${metric}_checked`);
    const problem =
      value === undefined || value < min || value > max
        ? `enter a number from ${min} to ${max}, or leave it blank for Unknown`
        : sourceProblem(source, checked, today);
    if (problem) problems.push(`${label}: ${problem}.`);
    return { metric, value: value ?? null, source_url: source, checked_on: checked };
  });
  return { rows, problems };
}

export interface CheckInput {
  check_key: CheckKey;
  result: CheckResult;
  source_url: string | null;
  checked_on: string | null;
}

export function readChecks(form: FormLike, today: string): { rows: CheckInput[]; problems: string[] } {
  const problems: string[] = [];
  const rows = CHECK_KEYS.map((check_key): CheckInput => {
    const answer = field(form, `${check_key}_result`);
    if (answer !== "clear" && answer !== "found") return { check_key, result: "unknown", source_url: null, checked_on: null };
    const source = field(form, `${check_key}_source`);
    const checked = field(form, `${check_key}_checked`);
    const problem = sourceProblem(source, checked, today);
    if (problem) problems.push(`${CHECKS[check_key].label}: ${problem}.`);
    return { check_key, result: answer, source_url: source, checked_on: checked };
  });
  return { rows, problems };
}

export function readWeights(form: FormLike): { weights: Record<FactorKey, number>; problems: string[] } {
  const problems: string[] = [];
  const weights = Object.fromEntries(
    FACTOR_KEYS.map((key) => {
      const typed = field(form, `weight_${key}`);
      if (!/^\d{1,3}$/.test(typed)) problems.push(`${FACTORS[key].label}: enter a whole number, 0 or more.`);
      return [key, Number(typed)];
    }),
  ) as Record<FactorKey, number>;
  const total = Object.values(weights).reduce((sum, weight) => sum + weight, 0);
  if (!problems.length && total !== 100) problems.push(`The weights must total 100. They total ${total} now.`);
  return { weights, problems };
}

export interface ComparisonInput {
  criterion: Criterion;
  value: string | null;
  source_url: string | null;
  checked_on: string | null;
  confirmed: boolean;
}

export function readComparisonProduct(form: FormLike, today: string): { name: string; website_url: string | null; facts: ComparisonInput[]; problems: string[] } {
  const problems: string[] = [];
  const name = field(form, "name").replace(/\s+/g, " ").slice(0, 120);
  if (name.length < 2) problems.push("Enter the product's name.");
  const website = field(form, "website_url");
  if (website && !isHttps(website)) problems.push("The product's website must start with https://");
  const facts = CRITERION_KEYS.map((criterion): ComparisonInput => {
    const value = field(form, `${criterion}_value`).slice(0, 600);
    if (!value) return { criterion, value: null, source_url: null, checked_on: null, confirmed: false };
    const source = field(form, `${criterion}_source`);
    if (!isHttps(source)) problems.push(`${CRITERIA[criterion].label}: add the page where you found it, starting with https://`);
    return { criterion, value, source_url: source, checked_on: today, confirmed: form.get(`${criterion}_confirmed`) === "yes" };
  });
  return { name, website_url: website || null, facts, problems };
}
