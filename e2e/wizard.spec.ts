import { expect, test, type Page } from "@playwright/test";
import { alert, dbAs, IDS, notice, postForm, serverFormFields, signIn, snap, sqlOnTestDatabase } from "./support/helpers";

/**
 * The launch wizard, Steps 1 to 3 (AW-01 to AW-07). Steps 4 to 6 are in wizard-research.spec.ts. The tests share one new brand,
 * started in the first test through the screens, as a beginner would.
 */
test.describe.configure({ mode: "serial" });

const BRAND = "Desk Tools Guide";
let wizard = "";
const brandId = () => wizard.split("/")[2];
const steps = (page: Page) => page.getByRole("navigation", { name: "Launch wizard steps" });
const step = (page: Page, key: string) => steps(page).locator(`li[data-step="${key}"]`);
const saved = (page: Page) => page.locator("[data-autosave]");

test("AW-04, AW-01: a brand starts from a name, without a domain, and opens at Step 1 of 12", async ({ page }) => {
  await signIn(page, "owner");
  await page.goto(`/clients/${IDS.vividha}`);
  await page.getByLabel("Working name").fill(BRAND);
  await page.getByRole("button", { name: "Start the brand" }).click();
  await expect(page).toHaveURL(/\/brands\/[0-9a-f-]+\/wizard\/profile$/);
  wizard = new URL(page.url()).pathname.replace("/profile", "");

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(BRAND);
  await expect(page.getByText("No domain yet, affiliate marketing")).toBeVisible();
  await expect(steps(page).locator("li")).toHaveCount(12);
  await expect(step(page, "profile")).toHaveAttribute("data-state", "open");
  await expect(step(page, "platform")).toContainText("Locked: finish Your profile first");
  await expect(step(page, "tracking")).toContainText("Not built yet");
  await snap(page, "wizard-1-start");

  // A locked step cannot be opened by its address, and says why.
  await page.goto(`${wizard}/platform`);
  await expect(alert(page)).toHaveText("Finish Your profile first.");
  // The same name twice is refused.
  await page.goto(`/clients/${IDS.vividha}`);
  await page.getByLabel("Working name").fill(BRAND.toUpperCase());
  await page.getByRole("button", { name: "Start the brand" }).click();
  await expect(alert(page)).toContainText("already has a brand called");
});

test("AW-02: answers save as they are typed, and survive closing the browser and signing in elsewhere", async ({ page, browser }) => {
  await signIn(page, "owner");
  await page.goto(wizard);
  await page.getByLabel("Your country").selectOption("IN");
  await page.getByLabel("Your interests").fill("productivity software");
  await expect(saved(page)).toHaveText("All answers saved.");
  await page.context().close();

  const other = await browser.newContext({ baseURL: "http://localhost:3100" });
  const second = await other.newPage();
  await signIn(second, "owner");
  await second.goto(wizard);
  await expect(second).toHaveURL(new RegExp(`${wizard}/profile$`));
  await expect(second.getByLabel("Your country")).toHaveValue("IN");
  await expect(second.getByLabel("Your interests")).toHaveValue("productivity software");

  // Continuing too early keeps the answers and names what is missing.
  await second.getByRole("button", { name: "Save and continue" }).click();
  await expect(alert(second)).toContainText("choose a language");
  await expect(second.getByLabel("Your interests")).toHaveValue("productivity software");
  await second.getByLabel("Your readers' country").selectOption("US");
  await second.getByLabel("Language of the site").selectOption("en-US");
  await second.getByLabel("Hours you have each week").fill("5");
  await second.getByLabel("Monthly budget").fill("2000");
  await second.getByRole("button", { name: "Save and continue" }).click();
  await expect(second).toHaveURL(/\/wizard\/platform/);
  await expect(step(second, "profile")).toHaveAttribute("data-state", "done");
  await other.close();
  expect(sqlOnTestDatabase(`select target_country from brands where id = '${brandId()}'`)).toBe("US");
});

test("AW-05: one platform is recommended, and every figure shows its source or Unknown", async ({ page }) => {
  await signIn(page, "owner");
  await page.goto(wizard);
  await expect(page).toHaveURL(new RegExp(`${wizard}/platform$`));
  await expect(page.locator("[data-recommended]")).toHaveAttribute("data-recommended", "clickbank");
  await expect(page.getByText("Why not Amazon Associates?")).toBeVisible();
  await expect(page.locator("[data-recommended]")).toContainText("payment to India");
  const rows = page.locator("tr[data-fact]");
  await expect(rows).toHaveCount(6);
  for (const cell of await rows.locator("td").all()) {
    const text = await cell.innerText();
    if (text.startsWith("Unknown")) continue;
    expect(text).toMatch(/Source, checked \d{4}-\d{2}-\d{2}/);
    await expect(cell.getByRole("link", { name: "Source" })).toHaveAttribute("href", /^https:\/\//);
  }
  await expect(page.locator('tr[data-fact="payout_india"] td').nth(0)).toContainText("Unknown");
  await snap(page, "wizard-2-platform");
});

test("AW-03: a step that does not work can be done by hand, and nothing is lost", async ({ page }) => {
  await signIn(page, "owner");
  await page.goto(`${wizard}/platform`);
  await expect(page.locator("[data-mode]")).toHaveAttribute("data-mode", "auto");
  await page.getByRole("button", { name: "Not working? Do this step by hand" }).click();
  await expect(page.locator("[data-mode]")).toHaveAttribute("data-mode", "guided");
  await expect(page.getByRole("heading", { name: "Choose by hand" })).toBeVisible();
  await page.goto(`${wizard}/profile`);
  await expect(page.getByLabel("Your interests")).toHaveValue("productivity software");
  await page.goto(`${wizard}/platform`);
  await page.getByRole("button", { name: "Try AUTO again" }).click();
  await expect(page.locator("[data-recommended]")).toBeVisible();
});

test("a platform that needs a live site moves the account step after Publish", async ({ page }) => {
  await signIn(page, "owner");
  await page.goto(`${wizard}/platform`);
  await page.getByRole("radio", { name: "Amazon Associates" }).check();
  await page.getByRole("button", { name: "Use this platform" }).click();
  await expect(notice(page)).toContainText("your account step now comes after Publish");
  const order = await steps(page).locator("li").evaluateAll((items) => items.map((li) => li.getAttribute("data-step")));
  expect(order.indexOf("account")).toBe(order.indexOf("publish") + 1);
  // Saving a choice does not lower the step's mode.
  await expect(step(page, "platform")).toContainText("Done, AUTO");
  await expect(step(page, "account")).toHaveAttribute("data-state", "locked");
});

test("AW-06, AW-03: the account guide, a rejection with advice, no private details, approval, and a failed connection", async ({ page }) => {
  await signIn(page, "owner");
  await page.goto(`${wizard}/platform`);
  await page.getByRole("radio", { name: "ClickBank" }).check();
  await page.getByRole("button", { name: "Use this platform" }).click();
  await expect(page).toHaveURL(/\/wizard\/account/);
  await expect(page.locator("ol.guide > li")).toHaveCount(7);
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await snap(page, "wizard-3-account");

  await page.getByLabel("Status of your account").selectOption("rejected");
  await page.getByLabel("If rejected, why?").selectOption("country");
  await page.getByRole("button", { name: "Save status" }).click();
  await expect(page.getByRole("heading", { name: "What to do about the rejection" })).toBeVisible();
  await expect(page.getByText("choose a platform that accepts your country")).toBeVisible();
  await expect(step(page, "account")).toHaveAttribute("data-state", "open");

  // A number that looks private is refused, and not repeated on the page or stored.
  await page.getByLabel("Account nickname").fill("123456789012");
  await page.getByRole("button", { name: "Save status" }).click();
  await expect(alert(page)).toContainText("looks like a private number or key");
  expect(await page.content()).not.toContain("123456789012");

  await page.getByLabel("Status of your account").selectOption("approved");
  await page.getByLabel("Account nickname").fill("vividham");
  await page.getByRole("button", { name: "Save status" }).click();
  await expect(notice(page)).toHaveText("Account approved. This step is done.");
  await expect(step(page, "account")).toHaveAttribute("data-state", "done");

  // The test server has no ClickBank key, so the automatic check fails here: the step turns to instructions.
  await expect(page.locator("[data-connection]")).toHaveAttribute("data-connection", "auto");
  await page.getByRole("button", { name: "Check the connection" }).click();
  await expect(alert(page)).toContainText("No ClickBank key is set on the server yet");
  await expect(page.locator("[data-connection]")).toHaveAttribute("data-connection", "guided");
  await expect(page.getByLabel("Account nickname")).toHaveValue("vividham");
  await expect(step(page, "account")).toHaveAttribute("data-state", "done");
  await snap(page, "wizard-4-approved");

  // The wizard goes on to the next unfinished step.
  await page.goto(wizard);
  await expect(page).toHaveURL(new RegExp(`${wizard}/discovery$`));
});

test("AW-07: the owner adds a platform by form, and it appears in Steps 2 and 3 in GUIDED mode", async ({ page }) => {
  await signIn(page, "owner");
  await page.goto("/platforms/new");
  await page.getByLabel("Name", { exact: true }).fill("Example Partners");
  await page.getByLabel("What to do").first().fill("Open the partner page and press Apply.");
  const commission = page.getByRole("group", { name: "Commission" });
  await commission.getByLabel("What you found").fill("20% per sale");
  await page.getByRole("button", { name: "Save platform" }).click();
  // A figure without its source is refused, and the form keeps what was typed.
  await expect(alert(page).or(page.locator('div.error[role="alert"]'))).toContainText("Commission: add the page where you found this");
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Example Partners");
  await page.getByRole("group", { name: "Commission" }).getByLabel("Page where you found it").fill("https://partners.example/terms");
  await page.getByRole("button", { name: "Save platform" }).click();
  await expect(notice(page)).toHaveText("Example Partners saved.");

  await page.goto(`${wizard}/platform`);
  const cell = page.locator('tr[data-fact="commission"]');
  await expect(cell).toContainText("20% per sale");
  // Too little is known about it to change the recommendation.
  await expect(page.locator("[data-recommended]")).toHaveAttribute("data-recommended", "clickbank");
  await expect(page.locator("[data-recommended]")).toContainText("Too little is known to score it: 0% of the information.");
  await page.getByRole("radio", { name: "Example Partners" }).check();
  await page.getByRole("button", { name: "Use this platform" }).click();
  await expect(page.locator("ol.guide > li")).toHaveText(/Open the partner page and press Apply/);
  await expect(page.locator("[data-mode]")).toHaveAttribute("data-mode", "guided");
  await expect(step(page, "account")).toHaveAttribute("data-state", "open");

  // Someone who has an account already sees the status first, with the guide folded away.
  await page.goto(`${wizard}/platform`);
  await page.getByRole("radio", { name: "Example Partners" }).check();
  await page.getByRole("radio", { name: "Yes" }).check();
  await page.getByRole("button", { name: "Use this platform" }).click();
  await expect(page.locator("details")).not.toHaveAttribute("open");
  await expect(page.getByLabel("Status of your account")).toBeVisible();

  // Going back to ClickBank finds the approved account as it was.
  await page.goto(`${wizard}/platform`);
  await page.getByRole("radio", { name: "ClickBank" }).check();
  await page.getByRole("button", { name: "Use this platform" }).click();
  await expect(step(page, "account")).toHaveAttribute("data-state", "done");
});

test("T-02: a viewer reads the wizard and cannot change it; another client sees nothing; only the owner manages platforms", async ({ page, browser }) => {
  await signIn(page, "clientViewer");
  await page.goto(`/clients/${IDS.vividha}`);
  await expect(page.getByRole("heading", { name: "Start a new brand" })).toHaveCount(0);
  await page.goto(`${wizard}/profile`);
  await expect(page.getByLabel("Your interests")).toHaveValue("productivity software");
  await page.getByLabel("Your interests").fill("changed by a viewer");
  await expect(saved(page)).toContainText("Only the owner and operators");
  const fields = await serverFormFields(page, `${wizard}/account`, "public_name");
  await postForm(page, `${wizard}/account`, { ...fields, status: "not_started", public_name: "" });
  expect(sqlOnTestDatabase(`select answers ->> 'interests' from wizard_steps where brand_id = '${brandId()}' and step_key = 'profile'`)).toBe("productivity software");
  expect(sqlOnTestDatabase(`select string_agg(status, ',') from aff_platform_accounts where brand_id = '${brandId()}' and public_name = 'vividham'`)).toBe("approved");
  expect((await page.goto("/platforms"))?.status()).toBe(404);

  const other = await dbAs("otherAdmin");
  const { data } = await other.from("wizard_steps").select("step_key");
  expect(data).toEqual([]);
  const context = await browser.newContext({ baseURL: "http://localhost:3100" });
  const stranger = await context.newPage();
  await signIn(stranger, "otherAdmin");
  expect((await stranger.goto(`${wizard}/profile`))?.status()).toBe(404);
  await context.close();
});

test("a dropshipping brand has no affiliate launch wizard (T-07)", async ({ page }) => {
  await signIn(page, "owner");
  await page.goto(`/brands/${IDS.famperia}/wizard/profile`);
  await expect(page.locator("p.error")).toContainText("Famperia is set up for dropshipping");
  await expect(page.getByLabel("Your interests")).toHaveCount(0);
});

test("a brand without a domain cannot set up a site or legal pages, and its screens still open", async ({ page }) => {
  await signIn(page, "owner");
  await page.goto(`/brands/${brandId()}/site`);
  await expect(page.getByText("This brand has no domain yet. Its site can be set up once a domain is chosen.")).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/\bnull\b|undefined/);
});

test("the wizard fits a phone screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, "owner");
  for (const key of ["profile", "platform", "account"]) {
    await page.goto(`${wizard}/${key}`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, key).toBeLessThanOrEqual(0);
    await snap(page, `wizard-phone-${key}`);
  }
});
