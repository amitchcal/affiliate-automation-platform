import { expect, test, type Page } from "@playwright/test";
import { alert, dbAs, IDS, notice, signIn, snap, sqlOnTestDatabase } from "./support/helpers";

/** The launch wizard, Steps 4 to 6 (AW-08 to AW-10), on a brand that has finished Steps 1 to 3. Product figures are invented. */
test.describe.configure({ mode: "serial" });

const BRAND = "aaaaaaaa-4444-4000-8000-000000000015";
const wizard = `/brands/${BRAND}/wizard`;
const TODAY = new Date().toISOString().slice(0, 10);
/** Each form shows its own refusal; the last action's is checked by its words. */
const refused = async (page: Page, words: string) => expect(page.locator('div.error[role="alert"]').filter({ hasText: words })).toBeVisible();
const step = (page: Page, key: string) => page.locator(`li[data-step="${key}"]`);
const count = (sql: string) => Number(sqlOnTestDatabase(`select count(*) from ${sql}`));
const offerId = (name: string) => sqlOnTestDatabase(`select id from offers where brand_id = '${BRAND}' and name = '${name}'`);

test.beforeAll(() => {
  sqlOnTestDatabase(`
    insert into brands (id, client_id, name, business_type) values ('${BRAND}', '${IDS.vividha}', 'Research Test', 'affiliate');
    insert into wizard_steps (brand_id, client_id, step_key, status, mode, answers)
    select '${BRAND}', '${IDS.vividha}', k, 'done', 'auto', a from (values
      ('profile', '{"country":"IN","market":"US","language":"en-US","budget":"0","currency":"INR","interests":"video software","hours":"5"}'::jsonb),
      ('platform', jsonb_build_object('platform_id', (select id from aff_platforms where key = 'clickbank'), 'has_account', 'yes')),
      ('account', '{}'::jsonb)) v(k, a);`);
});

test("AW-08: niche ideas, a warning, and a paste that reports every line it could not use", async ({ page }) => {
  await signIn(page, "owner");
  await page.goto(wizard);
  await expect(page).toHaveURL(/\/wizard\/discovery$/);
  await expect(page.locator("[data-mode]")).toHaveAttribute("data-mode", "assisted");
  await expect(page.getByLabel("Ask your assistant for ideas")).toHaveValue(/My interests: video software/);

  await page.getByLabel("Paste its answer").fill("Niche | Why\nVideo making software | You know it\nWeight loss | Many buyers");
  await page.getByRole("button", { name: "Show the ideas" }).click();
  await page.getByRole("radio", { name: /Weight loss/ }).check();
  await page.getByRole("button", { name: "Save niche" }).click();
  await expect(page.locator("[data-warning]")).toContainText("Health products often make claims");
  await page.getByRole("radio", { name: /Video making software/ }).check();
  await page.getByRole("button", { name: "Save niche" }).click();
  await expect(page.locator("[data-niche]")).toContainText("Video making software");
  await expect(page.locator("[data-warning]")).toHaveCount(0);

  // Too early to continue, and it says why.
  await page.getByRole("button", { name: "Continue to scoring" }).click();
  await expect(alert(page)).toHaveText("To continue: list at least 3 products (0 so far).");

  const table = "Name | Gravity | Avg $/Conversion | Sales page\nSketchMaker | 25 | $48.00 | https://sketch.example\nClipBuilder | Unknown | $30.00 | -\nSlideTool | 8 | 12 | -\nBroken | lots | 5 | -";
  await page.getByLabel("Paste the table").fill(table);
  await page.getByRole("button", { name: "Add these products" }).click();
  // Without a source nothing is saved, and the paste is still there.
  await refused(page, "Source: add the page where you found it");
  await expect(page.getByLabel("Paste the table")).toHaveValue(table);
  expect(count(`offers where brand_id = '${BRAND}'`)).toBe(0);
  await page.getByLabel("Page the figures come from").fill("https://market.example/list");
  await page.getByRole("button", { name: "Add these products" }).click();
  await expect(notice(page)).toContainText("3 added. 1 could not be read");
  await expect(page.locator("[data-unread]")).toContainText('Line 5: "lots" is not a figure for ClickBank gravity.');
  await expect(page.locator('tr[data-candidate="ClipBuilder"] td').nth(1)).toHaveText("Unknown");
  await expect(page.locator('tr[data-candidate="SketchMaker"]')).toContainText(`Source, checked ${TODAY}`);
  await snap(page, "wizard-5-products");
});

test("AW-08, AW-03: a product added by hand, one removed, and on to scoring", async ({ page }) => {
  await signIn(page, "owner");
  await page.goto(`${wizard}/discovery`);
  await page.getByRole("button", { name: "Not working? Do this step by hand" }).click();
  await expect(page.locator("[data-mode]")).toHaveAttribute("data-mode", "guided");
  await page.getByLabel("Product name").fill("HandTyped");
  await page.getByRole("button", { name: "Add this product" }).click();
  await expect(page.locator("tr[data-candidate]")).toHaveCount(4);
  await page.getByRole("button", { name: "Remove HandTyped" }).click();
  await expect(page.locator("tr[data-candidate]")).toHaveCount(3);
  await page.getByRole("button", { name: "Continue to scoring" }).click();
  await expect(page).toHaveURL(/\/wizard\/scoring/);
  await expect(step(page, "discovery")).toHaveAttribute("data-state", "done");
});

async function fill(page: Page, metric: string, value: string) {
  const field = page.locator(`fieldset[data-field="${metric}"]`);
  if (metric === "recurring") await field.getByLabel("What you found").selectOption(value);
  else await field.getByLabel("What you found").fill(value);
  await field.getByLabel("Page where you found it").fill(`https://source.example/${metric}`);
}

test("AW-09: little information means no recommendation; figures need a source; the score explains itself", async ({ page }) => {
  await signIn(page, "owner");
  await page.goto(`${wizard}/scoring`);
  await expect(page.locator("[data-recommend]")).toHaveAttribute("data-recommend", "none");
  await expect(page.locator('tr[data-product="SketchMaker"]')).toHaveAttribute("data-verdict", "not_enough");
  await expect(page.locator('tr[data-product="SketchMaker"]')).toContainText("30%");

  await page.getByRole("link", { name: "SketchMaker" }).click();
  // Approval is refused while too little is known.
  await page.getByRole("button", { name: "Approve this product" }).click();
  await refused(page, "Only 30% of the information is known; 60% is needed.");

  const ranking = page.locator('fieldset[data-field="strong_results"]');
  await ranking.getByLabel("What you found").fill("3");
  await page.getByRole("button", { name: "Save figures" }).click();
  await refused(page, "Strong sites in the first 10 results (0 to 10): add the page where you found it");
  await expect(ranking.getByLabel("What you found")).toHaveValue("3");

  for (const [metric, value] of [["strong_results", "3"], ["buyer_rating", "4.2"], ["cookie_days", "60"], ["recurring", "1"], ["support_items", "3"]]) await fill(page, metric, value);
  await page.getByRole("button", { name: "Save figures" }).click();
  await expect(notice(page)).toHaveText("Figures saved and scored.");
  await expect(page.locator("section[data-verdict]")).toHaveAttribute("data-verdict", "checks_open");
  await expect(page.locator("section[data-verdict]")).toContainText("65% of the information is known");
  // Every score shows its source, its date and a reason; every gap says Unknown.
  for (const row of await page.locator("tr[data-metric]").all()) {
    const text = await row.innerText();
    if (text.includes("Unknown")) expect(text).toContain("not guessed");
    else expect(text).toMatch(/: .+\.\s+Source, checked \d{4}-\d{2}-\d{2}/);
  }
  await expect(page.locator('tr[data-metric="refund_rate"]')).toContainText("Unknown");
  await snap(page, "wizard-6-score");
});

async function answerChecks(page: Page, found?: string) {
  for (const fieldset of await page.locator("fieldset[data-check]").all()) {
    const key = await fieldset.getAttribute("data-check");
    await fieldset.getByLabel("What you found").selectOption(key === found ? "found" : "clear");
    await fieldset.getByLabel("Page you looked at").fill("https://seller.example/terms");
  }
  await page.getByRole("button", { name: "Save checks" }).click();
}

test("AW-09: a reason to reject beats any score, and an approval needs the seller's terms", async ({ page }) => {
  await signIn(page, "owner");
  const product = `${wizard}/scoring/${offerId("SketchMaker")}`;
  await page.goto(product);
  await answerChecks(page, "complaints");
  await expect(page.locator("section[data-verdict]")).toHaveAttribute("data-verdict", "rejected");
  await page.getByRole("button", { name: "Approve this product" }).click();
  await refused(page, "This product cannot be approved: the seller has a pattern of serious complaints.");
  // The Offers tab is not a way round it.
  sqlOnTestDatabase(`insert into offer_rules (offer_id, client_id, compliance_risk, seller_restrictions, approved) values ('${offerId("SketchMaker")}', '${IDS.vividha}', 'low', 'low', true)`);
  await page.goto(`/brands/${BRAND}/offers`);
  await page.locator("li", { has: page.getByRole("heading", { name: /SketchMaker/ }) }).getByRole("button", { name: "Approve offer" }).click();
  await expect(alert(page)).toContainText("This product has a reason to be rejected");

  await page.goto(product);
  await answerChecks(page);
  await expect(page.locator("section[data-verdict]")).toHaveAttribute("data-verdict", "ready");
  await page.goto(`${wizard}/scoring`);
  await expect(page.locator("[data-recommend]")).toHaveAttribute("data-recommend", "SketchMaker");
  await snap(page, "wizard-7-ranked");

  await page.goto(product);
  await page.getByRole("button", { name: "Approve this product" }).click();
  await refused(page, "Add the page with the seller's affiliate terms");
  await page.getByLabel("Page with the seller's affiliate terms").fill("https://seller.example/terms");
  await page.getByLabel("Claims risk").selectOption("low");
  await page.getByLabel("How strict the seller is").selectOption("medium");
  await page.getByLabel("The seller's rules, in your own words").fill("Do not use the product name in a domain\nNo coupon pages");
  await page.getByLabel("I have read the seller's terms").check();
  await page.getByRole("button", { name: "Approve this product" }).click();
  await expect(page).toHaveURL(/\/wizard\/comparison/);
  await expect(step(page, "scoring")).toHaveAttribute("data-state", "done");
  expect(sqlOnTestDatabase(`select status || ' ' || channel from offers where id = '${offerId("SketchMaker")}'`)).toBe("approved organic");
  expect(sqlOnTestDatabase(`select jsonb_array_length(rules) from offer_rules where offer_id = '${offerId("SketchMaker")}'`)).toBe("2");
});

test("C-08: weights must total 100, change the score for this brand only, and can be reset", async ({ page }) => {
  await signIn(page, "owner");
  await page.goto(`${wizard}/scoring`);
  const score = page.locator('tr[data-product="ClipBuilder"] td').nth(2);
  await expect(score).toHaveText("20%");
  await page.getByText("Change how the score is weighted").click();
  await page.getByLabel("Commission per sale").fill("30");
  await page.getByRole("button", { name: "Save weights" }).click();
  await refused(page, "They total 110 now");
  await page.getByLabel("Refund rate").fill("5");
  await page.getByRole("button", { name: "Save weights" }).click();
  await expect(score).toHaveText("30%");
  expect(count("scoring_configs where client_id is null and profile = 'search' and weights ->> 'commission' = '20'")).toBe(1);
  await page.getByRole("button", { name: "Use the standard weights" }).click();
  await expect(score).toHaveText("20%");
});

const LINES = ["SketchMaker", "Doodle One", "Doodle Two", "Doodle Three"].flatMap((name) =>
  ["Features", "Strengths", "Weaknesses", "Best for"].map((criterion) => `${name} | ${criterion} | ${criterion} of ${name} | https://${name.toLowerCase().replaceAll(" ", "")}.example/page`));

test("AW-10: rivals from a paste stay unconfirmed until each source is opened, then the step finishes", async ({ page }) => {
  await signIn(page, "owner");
  await page.goto(wizard);
  await expect(page).toHaveURL(/\/wizard\/comparison$/);
  await expect(page.getByLabel("Copy this into an assistant")).toHaveValue(/compare "SketchMaker" \(https:\/\/sketch\.example\)/);
  await page.getByLabel("Paste its answer").fill(["Product | Criterion | Fact | Source", ...LINES, "Doodle One | Price range | $20 | my memory", "Doodle One | Commission | Unknown | -"].join("\n"));
  await page.getByRole("button", { name: "Add these facts" }).click();
  await expect(notice(page)).toContainText("16 facts saved for 4 products. 1 could not be read");
  await expect(page.locator("[data-unread]")).toContainText("It has no source link");
  await expect(page.locator('[data-cell="Doodle One:commission"]')).toHaveText("Unknown");
  await expect(page.locator("[data-problems] li")).toHaveCount(4);
  await page.getByRole("button", { name: "Finish the comparison" }).click();
  await expect(alert(page)).toContainText("Doodle Two: open the source links and confirm 4 facts");
  await snap(page, "wizard-8-comparison");

  for (const name of ["SketchMaker", "Doodle One", "Doodle Two", "Doodle Three"]) {
    const edit = page.locator(`details[data-edit="${name}"]`);
    await edit.locator("summary").click();
    for (const criterion of ["features", "strengths", "weaknesses", "best_for"]) {
      await edit.locator(`fieldset[data-criterion="${criterion}"]`).getByLabel("I opened this page and it says so").check();
    }
    await edit.getByRole("button", { name: `Save ${name}` }).click();
    await expect(notice(page)).toHaveText(`${name} saved.`);
  }
  await expect(page.locator("[data-problems]")).toHaveCount(0);
  await page.getByRole("button", { name: "Finish the comparison" }).click();
  await expect(notice(page)).toHaveText("Comparison finished.");
  await expect(page.getByText("You have finished every step that is built so far.")).toBeVisible();
  await expect(step(page, "comparison")).toHaveAttribute("data-state", "done");

  // Removing a rival leaves too few, so the step opens again.
  await page.goto(`${wizard}/comparison`);
  await page.locator('details[data-edit="Doodle Three"] summary').click();
  await page.getByRole("button", { name: "Remove Doodle Three" }).click();
  await expect(page.locator("[data-problems]")).toContainText("Add 1 more rival");
  await expect(step(page, "comparison")).toHaveAttribute("data-state", "open");
});

test("T-02: a viewer reads the research and cannot change it, and another client sees nothing", async ({ page }) => {
  await signIn(page, "clientViewer");
  await page.goto(`${wizard}/discovery`);
  await expect(page.locator("tr[data-candidate]")).toHaveCount(3);
  await page.getByRole("button", { name: "Remove ClipBuilder" }).click();
  await expect(alert(page)).toContainText("Only the owner and operators");
  const product = `${wizard}/scoring/${offerId("SketchMaker")}`;
  await page.goto(product);
  await fill(page, "payout", "99");
  await page.getByRole("button", { name: "Save figures" }).click();
  await refused(page, "Only the owner and operators");
  expect(count(`aff_facts where metric = 'payout' and value = 99`)).toBe(0);
  const other = await dbAs("otherAdmin");
  for (const table of ["aff_facts", "aff_offer_checks", "aff_comparison_products", "aff_comparison_facts"]) {
    const { data, error } = await other.from(table).select("*");
    expect(error, table).toBeNull();
    expect(data, table).toEqual([]);
  }
});

test("AW-09: a reason found after approval withdraws it and reopens Step 5", async ({ page }) => {
  await signIn(page, "owner");
  await page.goto(`${wizard}/scoring/${offerId("SketchMaker")}`);
  await answerChecks(page, "bans_traffic");
  await expect(notice(page)).toContainText("SketchMaker is no longer approved");
  await expect(step(page, "scoring")).toHaveAttribute("data-state", "open");
  await expect(step(page, "comparison")).toHaveAttribute("data-state", "locked");
  expect(sqlOnTestDatabase(`select status from offers where id = '${offerId("SketchMaker")}'`)).toBe("rejected");
});

test("Steps 4 to 6 fit a phone screen", async ({ page }) => {
  sqlOnTestDatabase(`update aff_offer_checks set result = 'clear' where offer_id = '${offerId("SketchMaker")}'; update offers set status = 'approved' where id = '${offerId("SketchMaker")}';
    update wizard_steps set status = 'done', answers = jsonb_build_object('offer_id', '${offerId("SketchMaker")}') where brand_id = '${BRAND}' and step_key = 'scoring'`);
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, "owner");
  for (const key of ["discovery", "scoring", `scoring/${offerId("SketchMaker")}`, "comparison"]) {
    await page.goto(`${wizard}/${key}`);
    await expect(page).toHaveURL(new RegExp(`${key}$`));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, key).toBeLessThanOrEqual(0);
    await snap(page, `wizard-phone-${key.split("/").length > 1 ? "product" : key}`);
  }
});
