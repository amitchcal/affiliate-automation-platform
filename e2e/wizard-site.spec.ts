import { expect, test, type Page } from "@playwright/test";
import { alert, brandUrl, dbAs, hostCode, IDS, notice, proveHost, rawGet, setDns, signIn, snap, sqlOnTestDatabase } from "./support/helpers";

/** The launch wizard, Steps 7 to 10 (AW-11 to AW-15), on a brand that has finished Steps 1 to 6. Products and facts are invented. */
test.describe.configure({ mode: "serial" });

const BRAND = "aaaaaaaa-4444-4000-8000-000000000016";
const OFFER = "aaaaaaaa-5555-4000-8000-000000000016";
const HOST = "plainreel-e2e.com";
const wizard = `/brands/${BRAND}/wizard`;
const refused = async (page: Page, words: string) => expect(page.locator('div.error[role="alert"]').filter({ hasText: words })).toBeVisible();
const step = (page: Page, key: string) => page.locator(`li[data-step="${key}"]`);
const sql = sqlOnTestDatabase;
const pageId = (type: string) => sql(`select id from site_pages where brand_id = '${BRAND}' and (page_type = '${type}' or template_key = '${type}')`);
const TYPES = ["review", "comparison", "best_for", "buying_guide", "faq", "about"];

test.beforeAll(() => {
  sql(`
    insert into brands (id, client_id, name, business_type, niche, target_country) values ('${BRAND}', '${IDS.vividha}', 'Working Name', 'affiliate', 'Video making software', 'US');
    insert into offers (id, client_id, brand_id, name, network, seller_ref, sales_page_url, status) values ('${OFFER}', '${IDS.vividha}', '${BRAND}', 'SketchMaker', 'clickbank', 'sketchco', 'https://sketch.example', 'draft');
    insert into offer_rules (offer_id, client_id, terms_url, compliance_risk, seller_restrictions, approved) values ('${OFFER}', '${IDS.vividha}', 'https://sketch.example/terms', 'low', 'low', true);
    update offers set status = 'approved' where id = '${OFFER}';
    insert into wizard_steps (brand_id, client_id, step_key, status, mode, answers)
    select '${BRAND}', '${IDS.vividha}', k, 'done', 'assisted', a from (values ('profile', '{"market":"US"}'::jsonb),
      ('platform', jsonb_build_object('platform_id', (select id from aff_platforms where key = 'clickbank'), 'has_account', 'yes')),
      ('account', '{}'::jsonb), ('discovery', '{}'::jsonb), ('scoring', '{"offer_id":"${OFFER}"}'::jsonb), ('comparison', '{}'::jsonb)) v(k, a);
    insert into aff_comparison_products (client_id, brand_id, offer_id, position, name)
      select '${IDS.vividha}', '${BRAND}', '${OFFER}', p, n from (values (0, 'SketchMaker'), (1, 'Doodle One'), (2, 'Doodle Two'), (3, 'Doodle Three')) v(p, n);
    insert into aff_comparison_facts (product_id, client_id, criterion, value, source_url, checked_on, confirmed)
      select c.id, c.client_id, k, initcap(replace(k, '_', ' ')) || ' of ' || c.name, 'https://' || lower(replace(c.name, ' ', '')) || '.example/' || k, '2026-12-28', true
      from aff_comparison_products c, unnest(array['price_range','features','strengths','weaknesses','best_for','commission']) k where c.offer_id = '${OFFER}';`);
  setDns(HOST, { registered: false });
  setDns("takenname-e2e.com", { registered: true });
});

test("AW-11: ten names are looked up; a seller's name is refused; the domain is recorded only when owned", async ({ page }) => {
  await signIn(page, "owner");
  await page.goto(wizard);
  await expect(page).toHaveURL(/\/wizard\/brand$/);
  await expect(page.getByLabel("Ask your assistant for ten names")).toHaveValue(/misspell any of these names: SketchMaker, sketchco, Doodle One/);
  await page.getByLabel("Paste its answer").fill(["Name | Domain | Why", `Plain Reel | ${HOST} | Short`, "Taken Name | takenname-e2e.com | x", "Sketch Makr | sketchmakr-e2e.com | Close", "Canvas Notes | canvasnotes-e2e.com | x", ...Array.from({ length: 6 }, (_, i) => `Idea ${"abcdef"[i]} | idea-${"abcdef"[i]}-e2e.com | x`)].join("\n"));
  await page.getByRole("button", { name: "Look these up" }).click();
  await expect(notice(page)).toHaveText("10 names saved and looked up.");
  await expect(page.locator("tr[data-name]")).toHaveCount(10);
  await expect(page.locator('tr[data-name="Plain Reel"] [data-availability]')).toHaveAttribute("data-availability", "free");
  await expect(page.locator('tr[data-name="Plain Reel"]')).toContainText("Source, checked");
  await expect(page.locator('tr[data-name="Taken Name"]')).toContainText("Registered already");
  await expect(page.locator('tr[data-name="Idea a"]')).toContainText("Unknown");
  await expect(page.locator('tr[data-name="Sketch Makr"]')).toContainText("Not allowed: SketchMaker");
  await expect(page.locator('tr[data-name="Canvas Notes"]')).toContainText("Check: Canva");
  await expect(page.getByLabel("The name to use").locator("option")).toHaveCount(10); // 9 usable, and "Choose…"
  await snap(page, "wizard-9-names");

  await page.getByLabel("The name to use").selectOption({ label: `Plain Reel (${HOST})` });
  await page.getByRole("button", { name: "Use this name" }).click();
  await refused(page, "Buy the domain on your registrar's own site");
  expect(sql(`select coalesce(domain, 'none') from brands where id = '${BRAND}'`)).toBe("none");
  await page.getByLabel("I searched the trademark registers").check();
  await page.getByLabel("I own this domain").check();
  await page.getByRole("button", { name: "Use this name" }).click();
  await expect(page).toHaveURL(/\/wizard\/site/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Plain Reel");
  expect(sql(`select domain from brands where id = '${BRAND}'`)).toBe(HOST);
  // Not through the database either.
  const { error } = await (await dbAs("owner")).from("brands").update({ domain: "sketchmaker-guide.com" }).eq("id", BRAND);
  expect(error?.message).toBe("brand_domain_uses_other_name");
});

test("AW-12: the look follows the niche, and ten pages are prepared from confirmed facts", async ({ page }) => {
  await signIn(page, "owner");
  await page.goto(`${wizard}/site`);
  await expect(page.getByRole("radio", { name: /Studio/ })).toBeChecked();
  await page.getByRole("button", { name: "Save and prepare my pages" }).click();
  await refused(page, "Enter a postal address");
  await page.getByLabel("Headline of the home page").fill("Choose video software without the sales talk");
  await page.getByLabel("Who runs the site").fill("Vividha Test");
  await page.getByLabel("Contact email").fill("hello@plainreel-e2e.com");
  await page.getByLabel("Postal address").fill("Kolkata, India");
  await page.getByLabel("Your affiliate link for SketchMaker").fill("https://seller.example/sketch?x=1");
  await page.getByRole("button", { name: "Save and prepare my pages" }).click();
  await expect(notice(page)).toHaveText("10 pages prepared. Finish each one below.");
  await expect(page.locator("li[data-page]")).toHaveCount(6);
  await expect(page.locator("li[data-legal]")).toHaveCount(4);
  await snap(page, "wizard-10-site");
  await page.getByRole("button", { name: "Continue to the check" }).click();
  await expect(alert(page)).toContainText('finish "SketchMaker review');
  expect(sql(`select draft_body like '%Features of Doodle Two%' and draft_body not like '%Price Range%' from site_pages where id = '${pageId("comparison")}'`)).toBe("t");
  expect(sql(`select destination from tracked_links where offer_id = '${OFFER}' and channel = 'site'`)).toBe("https://seller.example/sketch?x=1");
});

const FILLER = "Readers who make short explainer clips at home often want a simple tool and a clear idea of its limits before paying anything. ";
const finished = (body: string) => {
  const text = body.replace(/\[Write:[^\]]*\]/g, "Plain text written for this page.");
  const at = text.search(/^#{2,3} /m);
  return at < 0 ? text : `${text.slice(0, at)}${FILLER.repeat(18)}\n\n${text.slice(at)}`;
};

test("AW-12: an assistant's answer fills a page, and the page shows what the check would say", async ({ page }) => {
  await signIn(page, "owner");
  await page.goto(`${wizard}/site/${pageId("review")}`);
  await expect(page.locator('li[data-rule="Unfinished text"]').first()).toBeVisible();
  const prompt = await page.getByLabel("Copy this into Claude or ChatGPT").inputValue();
  expect(prompt).toContain("Never write \"we tested\"");
  await page.getByLabel("Paste its whole answer").fill("Here is your page, enjoy!");
  await page.getByRole("button", { name: "Fill in the page" }).click();
  await refused(page, "no line that says BODY:");
  const draft = prompt.slice(prompt.indexOf("The draft:") + 11);
  const at = draft.indexOf("BODY:\n");
  await page.getByLabel("Paste its whole answer").fill(`${draft.slice(0, at)}BODY:\n${finished(draft.slice(at + 6))}`);
  await page.getByRole("button", { name: "Fill in the page" }).click();
  await expect(notice(page)).toContainText("The page is filled in");
  await expect(page.locator('li[data-rule="Unfinished text"]')).toHaveCount(0);
  await expect(page.locator('li[data-rule="Nothing original on this page"]')).toBeVisible();

  // The others by hand, through the same form.
  for (const type of TYPES.slice(1)) {
    await page.goto(`${wizard}/site/${pageId(type)}`);
    const text = page.getByLabel(/^Text/);
    await text.fill(finished(await text.inputValue()));
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(notice(page)).toContainText("Saved as a draft");
  }
});

/** A small photograph, drawn in the browser, as a file a person would choose. */
async function photo(page: Page) {
  const data = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1800;
    canvas.height = 1200;
    const pen = canvas.getContext("2d")!;
    pen.fillStyle = "#cfd8d6";
    pen.fillRect(0, 0, 1800, 1200);
    pen.fillStyle = "#0b5a62";
    pen.fillRect(300, 260, 1200, 680);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  return { name: "desk.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") };
}

test("AW-15: a note needs a true day, and a test needs evidence; the picture is made smaller and shown", async ({ page }) => {
  await signIn(page, "owner");
  await page.goto(`${wizard}/site/${pageId("review")}`);
  const own = page.getByRole("region", { name: /Add something only you can/ });
  await own.getByLabel("Kind of note").selectOption("test");
  await own.getByLabel("Day it happened").fill("2026-12-20");
  await own.getByLabel("Your note").fill("We tested one thirty-second clip on a five-year-old laptop. Export took a little over two minutes.");
  await own.getByRole("button", { name: "Add this note" }).click();
  await refused(page, "A test needs evidence");
  await expect(own.getByLabel("Your note")).toHaveValue(/We tested one/);
  await own.getByLabel("File").first().setInputFiles(await photo(page));
  await expect(own.locator('[data-picture="ready"]').first()).toBeVisible();
  await own.getByLabel("What it shows").first().fill("The export window on my laptop");
  await own.getByLabel("This really happened").check();
  await own.getByRole("button", { name: "Add this note" }).click();
  await expect(notice(page)).toHaveText("Your note is on the page.");
  await expect(page.locator(".preview .ownnote")).toContainText("What we did, December 20, 2026");
  await expect.poll(() => page.locator(".preview .ownnote img").evaluate((img: HTMLImageElement) => { img.scrollIntoView(); return img.complete ? img.naturalWidth : 0; })).toBe(1400);
  await expect(page.locator("[data-page-clean]")).toBeVisible();
  await snap(page, "wizard-11-page");

  for (const [index, type] of ["comparison", "best_for", "buying_guide"].entries()) {
    await page.goto(`${wizard}/site/${pageId(type)}`);
    await own.getByLabel("Day it happened").fill("2026-12-21");
    await own.getByLabel("Your note").fill(`Observation ${index + 1}: the maker's page lists its export formats only near the very bottom.`);
    await own.getByLabel("This really happened").check();
    await own.getByRole("button", { name: "Add this note" }).click();
    await expect(page.locator("[data-page-clean]")).toBeVisible();
  }
  await page.goto(`${wizard}/site`);
  await page.getByRole("button", { name: "Continue to the check" }).click();
  await expect(page).toHaveURL(/\/wizard\/compliance/);
});

test("AW-13: a failure names the rule, the text and the fix, and nothing can be published", async ({ page }) => {
  sql(`update site_pages set draft_body = draft_body || E'\\n\\nThis is the best product. It costs $49.' where id = '${pageId("faq")}'`);
  await signIn(page, "owner");
  await page.goto(`${wizard}/compliance`);
  await page.getByRole("button", { name: "Check the site" }).click();
  await expect(alert(page)).toContainText("Not passed: 2 things to correct");
  await expect(page.locator('li[data-rule="States a price"]')).toContainText("$49");
  await expect(page.locator('li[data-rule="States a price"]')).toContainText("see the current price on the official site");
  await expect(page.locator('li[data-rule="Unsubstantiated superlative"] a')).toHaveAttribute("href", new RegExp(pageId("faq")));
  await expect(page.locator('tr[data-area="domain"]')).toContainText("Source, checked");
  await expect(step(page, "publish")).toHaveAttribute("data-state", "locked");
  await snap(page, "wizard-12-failed");
  // Not from the page editor, nor straight at the database.
  await page.goto(`/brands/${BRAND}/pages/${pageId("privacy")}`);
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(alert(page)).toContainText("Run Step 9 of the launch wizard again");
  const db = await dbAs("owner");
  const all = sql(`select string_agg(id::text, ',') from site_pages where brand_id = '${BRAND}'`).split(",");
  expect((await db.rpc("publish_checked_pages", { p_brand: BRAND, p_read: all })).error?.message).toBe("page_not_checked");
  expect((await db.rpc("record_compliance_run", { p_brand: BRAND, p_actor: BRAND, p_fingerprint: "x", p_findings: [] })).error?.message).toContain("permission denied");

  await page.goto(`${wizard}/site/${pageId("faq")}`);
  const text = page.getByLabel(/^Text/);
  await text.fill((await text.inputValue()).replace("\n\nThis is the best product. It costs $49.", ""));
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(notice(page)).toContainText("Saved as a draft");
  await page.goto(`${wizard}/compliance`);
  await page.getByLabel("Text of the seller's page").fill(`${"Some words of theirs. ".repeat(8)} ${FILLER}`);
  await page.getByRole("button", { name: "Compare" }).click();
  await refused(page, "Rewrite them in your own words");
  await page.getByRole("button", { name: "Check the site again" }).click();
  await expect(notice(page)).toHaveText("Passed. You can go on to Step 10.");
  await expect(step(page, "compliance")).toHaveAttribute("data-state", "done");

  // Any later change takes the pass away.
  await page.goto(`${wizard}/site/${pageId("about")}`);
  await page.getByLabel(/^Summary/).fill("Who runs Plain Reel, and how it earns money.");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(notice(page)).toContainText("Saved as a draft");
  await page.goto(`${wizard}/compliance`);
  await expect(page.locator("[data-check-state]")).toHaveAttribute("data-check-state", "changed");
  await expect(step(page, "publish")).toHaveAttribute("data-state", "locked");
  await page.getByRole("button", { name: "Check the site again" }).click();
  await expect(notice(page)).toHaveText("Passed. You can go on to Step 10.");
});

test("AW-14: nothing is public until every page is read, the domain is proven, and Go live is confirmed", async ({ page }) => {
  await signIn(page, "owner");
  await page.goto(wizard);
  await expect(page).toHaveURL(/\/wizard\/publish$/);
  const boxes = page.getByRole("region", { name: /Read and approve/ }).getByRole("checkbox");
  await expect(boxes).toHaveCount(10);
  for (const box of (await boxes.all()).slice(1)) await box.check();
  await page.getByRole("button", { name: "Approve these pages" }).click();
  await refused(page, "Tick every page");
  await boxes.first().check();
  await page.getByRole("button", { name: "Approve these pages" }).click();
  await expect(notice(page)).toContainText("Visitors still see nothing");
  await expect(page.getByRole("button", { name: "Go live" })).toHaveCount(0);

  await page.getByRole("button", { name: `Connect ${HOST}` }).click();
  const domain = page.locator("[data-domain]");
  await expect(domain).toContainText(hostCode(HOST, BRAND));
  await expect(domain).toContainText("76.76.21.21");
  await page.getByRole("button", { name: "Check domain" }).click();
  await expect(alert(page)).toContainText("was not found");
  await expect(page).toHaveURL(/\/wizard\/publish/);
  proveHost(HOST, hostCode(HOST, BRAND));
  await page.getByRole("button", { name: "Check domain" }).click();
  await expect(notice(page)).toHaveText(`${HOST} is verified.`);
  for (const path of ["/", "/sketchmaker-review", "/sitemap.xml", "/robots.txt"]) expect((await rawGet(HOST, path)).status, path).toBe(404);
  await snap(page, "wizard-13-publish");

  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("button", { name: "Go live" }).click();
  expect(sql(`select status from aff_sites where brand_id = '${BRAND}'`)).toBe("draft");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Go live" }).click();
  await expect(notice(page)).toContainText("Your site is live");
  await page.getByRole("button", { name: "Finish this step" }).click();
  await refused(page, "tick both boxes");
  await page.getByLabel("The sitemap opens").check();
  await page.getByLabel("I submitted it in Search Console").check();
  await page.getByRole("button", { name: "Finish this step" }).click();
  await expect(notice(page)).toHaveText("Your site is live and Google knows about it.");
  await expect(step(page, "publish")).toHaveAttribute("data-state", "done");
});

test("AW-12: a visitor finds a complete, labelled, fast site on phone and computer", async ({ browser }) => {
  const visitor = await browser.newPage();
  const outside: string[] = [];
  const errors: string[] = [];
  visitor.on("request", (request) => { if (!new URL(request.url()).host.startsWith(HOST) && !request.url().startsWith("data:")) outside.push(request.url()); });
  visitor.on("pageerror", (error) => errors.push(error.message));
  await visitor.goto(brandUrl(HOST));
  await expect(visitor.locator("h1")).toHaveText("Choose video software without the sales talk");
  await expect(visitor.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveCount(6);
  await expect(visitor.locator("main .disclosure")).toContainText("earns a commission");
  await snap(visitor, "site-home");

  const map = await rawGet(HOST, "/sitemap.xml");
  const addresses = [...map.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => new URL(match[1]));
  expect(addresses).toHaveLength(11);
  expect((await rawGet(HOST, "/robots.txt")).body).toContain(`Sitemap: https://${HOST}/sitemap.xml`);
  const titles = new Set<string>();
  for (const address of addresses) {
    expect(address.host).toBe(HOST);
    await visitor.goto(brandUrl(HOST, address.pathname));
    await expect(visitor.locator("h1")).toHaveCount(1);
    titles.add(await visitor.title());
    await expect(visitor.locator('link[rel="canonical"]')).toHaveAttribute("href", address.pathname === "/" ? new RegExp(`^https://${HOST}/?$`) : address.href);
    if (!["/privacy", "/terms", "/contact", "/affiliate-disclosure"].includes(address.pathname)) {
      expect(await visitor.locator('meta[name="description"]').getAttribute("content"), address.pathname).toBeTruthy();
      const data = JSON.parse(await visitor.locator('script[type="application/ld+json"]').innerText());
      expect(data["@context"]).toBe("https://schema.org");
      expect(JSON.stringify(data)).not.toMatch(/AggregateRating|"Offer"|"Review"/);
    }
    for (const link of await visitor.locator('main a[href*="/go/"]').all()) await expect(link).toHaveAttribute("rel", /sponsored/);
    for (const href of await visitor.locator('a[href^="/"]').evaluateAll((links) => links.map((a) => a.getAttribute("href")!))) {
      if (!href.startsWith("/go/")) expect(addresses.map((a) => a.pathname), `${address.pathname} links to ${href}`).toContain(href);
    }
    for (const width of [320, 390, 768, 1280]) {
      await visitor.setViewportSize({ width, height: 844 });
      expect(await visitor.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${address.pathname} at ${width}`).toBeLessThanOrEqual(0);
    }
    await expect(visitor.locator("body")).not.toContainText(/\[\[|\[Write|undefined|\bnull\b/);
  }
  expect(titles.size).toBe(11);
  expect(outside).toEqual([]);
  expect(errors).toEqual([]);

  await visitor.goto(brandUrl(HOST, "/sketchmaker-review"));
  await expect(visitor.locator(".ownnote")).toContainText("What we did");
  expect((await visitor.request.get(brandUrl(HOST, (await visitor.locator(".ownnote img").getAttribute("src"))!)).catch(() => null))?.status() ?? (await rawGet(HOST, (await visitor.locator(".ownnote img").getAttribute("src"))!)).status).toBe(200);
  await snap(visitor, "site-review");
  await visitor.goto(brandUrl(HOST, "/sketchmaker-alternatives"));
  await expect(visitor.locator("main .disclosure")).toContainText("The other products listed do not pay us");
  await expect(visitor.locator("table")).toContainText("Features of Doodle Two");
  await snap(visitor, "site-comparison");
  await visitor.setViewportSize({ width: 390, height: 844 });
  await snap(visitor, "site-comparison-phone");
  await visitor.goto(brandUrl(HOST));
  await snap(visitor, "site-home-phone");
  const click = await rawGet(HOST, "/go/sketchmaker?from=sketchmaker-review");
  expect(click.location).toMatch(/^https:\/\/seller\.example\/sketch\?x=1&tid=/);
  await visitor.close();
});

test("AW-14, T-02: a later edit stays private; a viewer can change nothing; another client sees nothing", async ({ page, browser }) => {
  await signIn(page, "owner");
  await page.goto(`${wizard}/site/${pageId("about")}`);
  await page.getByLabel("Title", { exact: true }).fill("An unapproved title");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(notice(page)).toContainText("Saved as a draft");
  expect((await rawGet(HOST, "/about")).body).not.toContain("An unapproved title");
  // It passes the check again, and comes back unticked: a changed page is read again before visitors see it.
  await page.goto(`${wizard}/compliance`);
  await page.getByRole("button", { name: "Check the site again" }).click();
  await expect(notice(page)).toContainText("Passed");
  await page.goto(`${wizard}/publish`);
  await expect(page.getByLabel(/An unapproved title \(changed since you approved it\)/)).not.toBeChecked();
  await page.getByRole("button", { name: "Approve these pages" }).click();
  await refused(page, "Tick every page");

  const context = await browser.newContext({ baseURL: "http://localhost:3100" });
  const viewer = await context.newPage();
  await signIn(viewer, "clientViewer");
  await viewer.goto(`${wizard}/site/${pageId("about")}`);
  await viewer.getByLabel("Title", { exact: true }).fill("Changed by a viewer");
  await viewer.getByRole("button", { name: "Save draft" }).click();
  await refused(viewer, "Only the owner and operators");
  await viewer.goto(`${wizard}/compliance`);
  await viewer.getByRole("button", { name: "Check the site again" }).click();
  await expect(alert(viewer)).toContainText("Only the owner and operators");
  await context.close();
  const other = await dbAs("otherAdmin");
  for (const table of ["aff_brand_names", "aff_images", "aff_original_notes", "aff_compliance_runs"]) {
    const { data, error } = await other.from(table).select("*");
    expect(error, table).toBeNull();
    expect(data, table).toEqual([]);
  }
});

test("Steps 7 to 10 fit a phone screen", async ({ page }) => {
  sql(`update wizard_steps set status = 'done' where brand_id = '${BRAND}'`);
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, "owner");
  for (const key of ["brand", "site", `site/${pageId("review")}`, "compliance", "publish"]) {
    await page.goto(`${wizard}/${key}`);
    await expect(page).toHaveURL(new RegExp(`${key}$`));
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), key).toBeLessThanOrEqual(0);
    await snap(page, `wizard-phone-${key.split("/")[0]}${key.includes("/") ? "-page" : ""}`);
  }
});
