import { describe, expect, it, vi } from "vitest";
import { renderMarkdown } from "@/core/content/markdown";
import type { ComparisonProduct, Criterion } from "@/modules/affiliate/research/comparison";
import { distance, namePrompt, parseNames, resembles, similarity } from "./names";
import { comparisonTable, countWords, insertBlock, PAGE_TYPE_KEYS, PAGE_TYPES, pagePrompt, parsePastedPage, prepareDraft, sourceList, type BuildContext } from "./page-types";
import { questions, scriptJson, sitemap, structuredData } from "./seo";
import { checkSite, copiedPhrases, type Snapshot } from "./site-check";
import { contrast, THEMES, themeFor, THEME_KEYS } from "./themes";
vi.mock("server-only", () => ({}));
const { askRegistry, registryLookup } = await import("./registry");

const product = (name: string, position: number): ComparisonProduct => ({
  id: name, name, position, website_url: null,
  aff_comparison_facts: (["price_range", "features", "strengths", "weaknesses", "best_for", "commission"] as Criterion[]).map((criterion) => ({
    criterion, value: criterion === "price_range" ? "$49" : criterion === "commission" ? "50 percent" : `${criterion.replace("_", " ")} of ${name}`,
    source_url: `https://${name.toLowerCase().replace(/ /g, "")}.example/${criterion}`, checked_on: "2026-12-28", confirmed: true,
  })),
});
const ctx: BuildContext = {
  brand: "Plain Reel", operator: "Op Ltd", email: "a@plainreel.com", niche: "Video making software", product: "SketchMaker",
  products: [product("SketchMaker", 0), product("Doodle One", 1), product("Doodle Two", 2), product("Doodle Three", 3)], sellerRules: ["No coupon pages"],
};

describe("AW-11: names", () => {
  it("reads ten ideas and lists what it cannot read", () => {
    const { ideas, unread } = parseNames("Name | Domain | Why\n1. Plain Reel | https://www.plainreel.com/ | Short\nNo domain | not a domain | x\nOnly name");
    expect(ideas).toEqual([{ name: "Plain Reel", domain: "plainreel.com", reason: "Short" }]);
    expect(unread.map((line) => line.line)).toEqual([3, 4]);
  });
  it("refuses the product, its seller, a rival, and their misspellings", () => {
    const refuse = (name: string, domain: string) => similarity({ name, domain }, ["SketchMaker", "sketchco", "Doodle One", "ClickBank"]).blocked;
    for (const [name, domain] of [["Reviews", "sketchmakerreviews.com"], ["Sketch Makr", "best-stuff.com"], ["X", "sketch-maker-guide.com"], ["X", "sketchmaler.com"], ["X", "doodle-one.net"], ["X", "clikbank-help.com"]]) {
      expect(refuse(name, domain), `${name} ${domain}`).not.toEqual([]);
    }
    for (const [name, domain] of [["Plain Reel", "plainreel.com"], ["Frame Notes", "framenotes.com"], ["The Moving Page", "themovingpage.com"]]) expect(refuse(name, domain), domain).toEqual([]);
  });
  it("warns about a famous brand without refusing it", () => {
    expect(similarity({ name: "Canvas Guide", domain: "canvasguide.com" }, [])).toEqual({ blocked: [], similar: ["Canva"] });
    expect(similarity({ name: "Yutube Tips", domain: "yutubetips.com" }, []).similar).toContain("YouTube");
  });
  it("measures misspellings", () => {
    expect([distance("abc", "abc"), distance("abc", "abd"), distance("", "ab")]).toEqual([0, 1, 2]);
    expect(resembles("ab", "abcdefghi")).toBe(false);
    expect(namePrompt("Dogs", ["SketchMaker"], "the United States")).toContain("SketchMaker");
  });
  it("asks only the registry, and says unknown when it does not know", async () => {
    const asked: string[] = [];
    const answer = (status: number) => async (url: string) => (asked.push(url), status);
    expect(await askRegistry("plainreel.com", answer(404))).toEqual({ availability: "free", source: "https://rdap.verisign.com/com/v1/domain/plainreel.com" });
    expect((await askRegistry("plainreel.net", answer(200))).availability).toBe("taken");
    expect((await askRegistry("plainreel.com", answer(429))).availability).toBe("unknown");
    expect((await askRegistry("plainreel.com", async () => { throw new Error("offline"); })).availability).toBe("unknown");
    expect(asked).toHaveLength(3);
    expect(await askRegistry("plainreel.in", answer(404))).toEqual({ availability: "unknown", source: null });
    expect(await askRegistry("a.plainreel.com", answer(404))).toEqual({ availability: "unknown", source: null });
    expect(asked).toHaveLength(3);
    expect(() => registryLookup({ E2E_DNS_FAKE_FILE: "x", NEXT_PUBLIC_SUPABASE_URL: "https://hosted.example" })).toThrow("STOP");
  });
});

describe("AW-12: design", () => {
  it("takes the look from the niche", () => {
    expect(["Video making software", "Dog training", "Password managers", "Bread baking", "Learn Spanish", "Something else"].map(themeFor)).toEqual(["studio", "field", "workshop", "kitchen", "study", "study"]);
  });
  it("every look can be read: at least 4.5 to 1 for all text", () => {
    for (const key of THEME_KEYS) {
      const t = THEMES[key];
      for (const paper of [t.paper, t.raised]) for (const ink of [t.ink, t.text, t.muted, t.accent]) expect(contrast(ink, paper), `${key} ${ink} on ${paper}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast("#ffffff", t.accent), key).toBeGreaterThanOrEqual(4.5);
    }
  });
});

/** A finished answer, as the owner's assistant would return it. */
const filler = "Readers who make short explainer clips at home often want a simple tool and a clear idea of its limits before paying. ";
const finish = (body: string, min: number) => {
  let text = body.replace(/\[Write:[^\]]*\]/g, "Plain text written for this page.");
  while (countWords(text) < min) text = `${filler}\n\n${text}`;
  return text;
};
const NOTE = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

function goodSite(): Snapshot {
  const pages: Snapshot["pages"] = PAGE_TYPE_KEYS.map((type, index) => {
    const { draft_body, ...draft } = prepareDraft(type, ctx);
    let body = draft_body.replace(/\[Write:[^\]]*\]/g, "Plain text written for this page.");
    while (countWords(body) < PAGE_TYPES[type].minWords) body = insertBlock(body, `${filler}(${countWords(body)})`);
    if (PAGE_TYPES[type].needsNote) body = insertBlock(body, `[[note:${NOTE(index)}]]`);
    return { ...draft, body, id: `p${index}`, kind: PAGE_TYPES[type].kind, page_type: type, offer_id: PAGE_TYPES[type].kind === "offer" ? "o1" : null, template_key: null };
  });
  for (const key of ["affiliate-disclosure", "privacy", "terms", "contact"]) {
    pages.push({ id: key, kind: "standard", page_type: null, slug: key, title: key, summary: "", body: "Plain Reel plainreel.com a@plainreel.com guaranteed", meta_title: "", meta_description: "", offer_id: null, template_key: key });
  }
  return {
    brand: { name: "Plain Reel", domain: "plainreel.com", operator: "Op", address: "Addr", email: "a@plainreel.com", tagline: "Make clearer videos" }, theme: "studio", pages,
    offers: [{ id: "o1", name: "SketchMaker", status: "approved", network: "clickbank", seller_ref: "sketchco", affiliate_link: "https://seller.example/?x=1", sales_page_url: null, rules: [], banned_claims: ["go viral"], site_link: "https://seller.example/?x=1" }],
    rivals: ["Doodle One", "Doodle Two", "Doodle Three"],
    notes: [0, 1, 2, 3].map((n) => ({ id: NOTE(n), kind: "observation", note: `Observation number ${n}: the seller's page lists its formats near the bottom.`, happened_on: "2026-12-20", image_id: null, evidence_url: null })),
    images: [], platform_rules: [],
  };
}
const rules = (site: Snapshot) => checkSite(site).map((finding) => finding.rule);
const edit = (type: string, change: (page: Snapshot["pages"][number]) => void) => {
  const site = goodSite();
  change(site.pages.find((page) => page.page_type === type || page.template_key === type)!);
  return rules(site);
};

describe("AW-13: the compliance check", () => {
  it("passes a finished site", () => expect(checkSite(goodSite())).toEqual([]));

  it("fails the prepared drafts until they are finished", () => {
    const site = goodSite();
    site.pages.find((page) => page.page_type === "review")!.body = prepareDraft("review", ctx).draft_body;
    const found = checkSite(site);
    expect(found.filter((f) => f.rule === "Unfinished text").length).toBeGreaterThan(1);
    expect(found.map((f) => f.rule)).toContain("Nothing original on this page");
  });

  it.each([
    ["the best product", "Unsubstantiated superlative"], ["Hurry, limited time", "False scarcity or urgency"], ["It is guaranteed", "Absolute or health claim"],
    ["We tested it for a week", "Claims first-hand use without evidence"], ["You will go viral", "Banned by the seller's rules"], ["It costs $49 today", "States a price"], ["about 49 dollars", "States a price"],
    ["Use this coupon", "Offers a discount"], ["An unbiased comparison", "Poses as neutral"], ["Rated 4.8/5", "Rating or testimonial that cannot be verified"], ["★★★★★", "Rating or testimonial that cannot be verified"],
    ["[Buy](https://abc.hop.clickbank.net)", "Affiliate link typed into the text"], ["[Buy](https://seller.example/?x=1)", "Affiliate link typed into the text"], ["[x](/nowhere)", "Link to a page that does not exist"],
    ["[[note:gone]]", "Note not found"], ["[[image:gone]]", "Picture not found"], ["Hello {{brand}}", "Unfinished text"],
  ])("refuses %s", (text, rule) => {
    expect(edit("buying_guide", (page) => (page.body += `\n\n${text}`))).toContain(rule);
  });

  it("names the page, the text and the fix", () => {
    const site = goodSite();
    site.pages[3].body += "\n\nIt costs $49.";
    expect(checkSite(site)).toEqual([expect.objectContaining({ rule: "States a price", area: "price", page_id: "p3", page: site.pages[3].title, text: "$49", fix: expect.stringContaining("official site") })]);
  });

  it("allows first-hand wording only beside a test note on the same page", () => {
    const site = goodSite();
    site.pages[3].body += "\n\nWe tested one clip.";
    site.notes[0] = { ...site.notes[0], kind: "test", evidence_url: "https://x.example" };
    expect(rules(site)).toEqual(["Claims first-hand use without evidence"]);
    site.notes[3] = { ...site.notes[3], kind: "test", evidence_url: "https://x.example" };
    expect(rules(site)).toEqual([]);
  });

  it("checks the notes themselves, and refuses one note on two pages", () => {
    const site = goodSite();
    site.notes[1].note += " We tried it and it costs $20.";
    expect(rules(site)).toEqual(["Claims first-hand use without evidence", "States a price"]);
    expect(edit("faq", (page) => (page.body += `\n\n[[note:${NOTE(0)}]]`))).toContain("Same note on two pages");
  });

  it.each([
    ["review", (p: Snapshot["pages"][number]) => (p.body = p.body.replace("## Who should look elsewhere", "## Notes")), "Does not say who should look elsewhere"],
    ["review", (p: Snapshot["pages"][number]) => (p.body = p.body.replace(/\[\[cta:.+\]\]/g, "")), "No labelled affiliate button"],
    ["best_for", (p: Snapshot["pages"][number]) => (p.body = p.body.replace("we have not used the product ourselves", "enjoy")), "Does not say that you have not used the product"],
    ["faq", (p: Snapshot["pages"][number]) => (p.meta_title = "Short"), "Search title is too short"],
    ["faq", (p: Snapshot["pages"][number]) => (p.meta_description = "x".repeat(200)), "Search description is too long"],
    ["about", (p: Snapshot["pages"][number]) => (p.body = "Hi."), "Page is too thin"],
    ["privacy", (p: Snapshot["pages"][number]) => (p.body = "old-domain.com"), "Legal page names another domain"],
    ["affiliate-disclosure", (p: Snapshot["pages"][number]) => (p.body = "Old name"), "Legal page names another brand"],
  ])("refuses a %s page that breaks its own rule", (type, change, rule) => expect(edit(type, change)).toContain(rule));

  it("refuses a missing page, a taken-back product, a seller's name and missing details", () => {
    const missing = goodSite();
    missing.pages = missing.pages.filter((page) => page.page_type !== "faq" && page.template_key !== "terms");
    expect(rules(missing).filter((rule) => rule === "Page missing")).toHaveLength(2);
    const rejected = goodSite();
    rejected.offers[0].status = "rejected";
    expect(rules(rejected).filter((rule) => rule === "Product not approved")).toHaveLength(3);
    const named = goodSite();
    named.brand.domain = "sketchmakr.com";
    expect(rules(named)).toContain("Uses another company's name");
    expect(rules({ ...goodSite(), theme: null, brand: { ...goodSite().brand, address: "", tagline: "" } })).toEqual(["Business details missing", "Home page has no headline", "No design chosen"]);
  });

  it("does not let a rival that also pays be called unpaid", () => {
    const site = goodSite();
    site.offers.push({ ...site.offers[0], id: "o2", name: "doodle two", affiliate_link: "https://b.example/?y=1", site_link: null });
    expect(rules(site)).toEqual(["Says a rival does not pay you, but it does", "Says a rival does not pay you, but it does"]);
  });

  it("asks for Amazon's own sentence when Amazon pays", () => {
    const site = goodSite();
    site.offers[0].network = "amazon_associates";
    expect(rules(site)).toEqual(["Amazon's required sentence is missing"]);
  });

  it("finds sentences copied from the seller", () => {
    const seller = "Create amazing whiteboard videos in minutes with no design skills needed at all.";
    expect(copiedPhrases("They say: create amazing whiteboard videos in minutes, with no design skills. Fine.", seller)).toEqual(["create amazing whiteboard videos in minutes with no design skills"]);
    expect(copiedPhrases("Whiteboard videos, made quickly.", seller)).toEqual([]);
  });
});

describe("AW-12: pages", () => {
  it("prepares the comparison from confirmed facts, without prices or commission", () => {
    const table = comparisonTable(ctx.products);
    expect(table.split("\n")).toHaveLength(6);
    expect(table).not.toMatch(/\$49|50 percent/);
    const unconfirmed = structuredClone(ctx.products);
    unconfirmed[1].aff_comparison_facts.forEach((fact) => (fact.confirmed = false));
    expect(comparisonTable(unconfirmed)).toContain("Not stated");
    expect(sourceList(unconfirmed)).not.toContain("doodleone.example");
    expect(sourceList(ctx.products)).toContain("[sketchmaker.example](https://sketchmaker.example/features), checked 2026-12-28");
  });
  it("gives every page an address, and search fields of the right length", () => {
    const drafts = PAGE_TYPE_KEYS.map((type) => prepareDraft(type, ctx));
    expect(drafts.map((draft) => draft.slug)).toEqual(["sketchmaker-review", "sketchmaker-alternatives", "which-video-making-software-suits-you", "how-to-choose-video-making-software", "questions", "about"]);
    expect(new Set(drafts.map((draft) => draft.meta_title)).size).toBe(6);
  });
  it("reads an assistant's answer back, with or without decoration", () => {
    const draft = prepareDraft("faq", ctx);
    expect(pagePrompt("faq", ctx, draft)).toContain("No coupon pages");
    const answer = "```\n**TITLE:** Questions\nSEARCH TITLE: Search words\nSEARCH DESCRIPTION: Words: with a colon\nSUMMARY: One.\nBODY:\n\n## A\n\nText\n```";
    expect(parsePastedPage(answer)).toEqual({ title: "Questions", meta_title: "Search words", meta_description: "Words: with a colon", summary: "One.", draft_body: "## A\n\nText" });
    expect(parsePastedPage("Here is your page")).toContain("BODY");
    expect(parsePastedPage("TITLE: x\nBODY:\ntext")).toContain("SEARCH TITLE");
  });
  it("puts a note before the closing sections, once", () => {
    const body = "Text\n\n## How we prepared this page\n\nx";
    const once = insertBlock(body, "[[note:1]]");
    expect(once).toBe("Text\n\n[[note:1]]\n\n## How we prepared this page\n\nx");
    expect(insertBlock(once, "[[note:1]]")).toBe(once);
    expect(finish("x", 5).length).toBeGreaterThan(1);
  });
});

describe("AW-12: rendering and search data", () => {
  it("renders tables and blocks, and never lets a page inject markup", () => {
    const html = renderMarkdown("| | A <b> |\n| --- | --- |\n| Row | [x](/y) |\n\n[[note:7]]\n[[other:1]]", { linkBase: "/site/a.com", block: (name, id) => (name === "note" ? `<aside>${id}</aside>` : undefined) });
    expect(html).toContain('<th scope="col">A &lt;b&gt;</th>');
    expect(html).toContain('<td><a href="/site/a.com/y">x</a></td>');
    expect(html).toContain("<aside>7</aside>");
    expect(html).not.toContain("other");
  });
  it("lists every page in the sitemap", () => {
    const text = sitemap("plainreel.com", [{ slug: "a", published_at: "2026-12-28T01:02:03Z" }]);
    expect(text).toContain("<loc>https://plainreel.com/</loc>");
    expect(text).toContain("<loc>https://plainreel.com/a</loc><lastmod>2026-12-28</lastmod>");
  });
  it("declares articles and questions, never ratings or prices", () => {
    const faq = prepareDraft("faq", ctx).draft_body;
    expect(questions(faq)).toHaveLength(5);
    expect(questions(faq).at(-1)!.answer).toBe("Some links on this site pay us a commission if you buy. It does not change your price. Read our disclosure.");
    const data = JSON.stringify(structuredData({ host: "plainreel.com", brand: "Plain Reel", page: { slug: "a", title: "T", description: "D", type: "review", published_at: "2026-12-28", body: "x" } }));
    expect(data).toContain('"Article"');
    expect(data).not.toMatch(/Rating|Offer|"Review"|Product/);
    expect(scriptJson({ a: "</script>" })).not.toContain("</script>");
  });
});
