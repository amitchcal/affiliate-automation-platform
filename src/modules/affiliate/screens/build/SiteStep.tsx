import Link from "next/link";
import { ConfirmButton } from "@/core/components/ConfirmButton";
import { KeepForm } from "@/core/components/KeepForm";
import { ModeNotice } from "@/core/wizard/ModeNotice";
import { deleteOldPage, finishSite, prepareSite, refreshLegalPages } from "@/modules/affiliate/build/actions";
import { loadBuild } from "@/modules/affiliate/build/load";
import { countWords, PAGE_TYPE_KEYS, PAGE_TYPES } from "@/modules/affiliate/build/page-types";
import { unfinished } from "@/modules/affiliate/build/site-check";
import { isTheme, THEME_KEYS, themeFor, THEMES } from "@/modules/affiliate/build/themes";
import { switchMode } from "@/modules/affiliate/wizard/actions";
import { loadWizard, openStep, wizardPath } from "@/modules/affiliate/wizard/load";
import { StepHeading, WizardFrame, type WizardPageProps } from "../wizard/WizardFrame";

/** Step 8 (AW-12, AW-15): the look, the details, and ten pages. */
export default async function SiteStep({ params, searchParams }: WizardPageProps) {
  const { brandId } = await params;
  const { notice, error } = await searchParams;
  const { supabase, list, rows, answers } = await loadWizard(brandId);
  const { item, row } = openStep(brandId, list, rows, "site");
  const { brand, offer, pages, site } = await loadBuild(supabase, brandId, answers("scoring").offer_id);
  const suggested = themeFor(brand.niche ?? "");
  const theme = isTheme(site?.theme) ? site.theme : suggested;
  const legal = pages.filter((page) => page.kind === "standard");
  const typed = PAGE_TYPE_KEYS.flatMap((type) => pages.filter((page) => page.page_type === type && (!page.offer_id || page.offer_id === offer?.id)));
  const old = pages.filter((page) => page.page_type && page.offer_id && page.offer_id !== offer?.id);
  const brandField = <input type="hidden" name="brand_id" value={brandId} />;

  return (
    <WizardFrame brandId={brandId} list={list} current="site" notice={notice} error={error}>
      <StepHeading item={item} />
      <ModeNotice brandId={brandId} item={item} switchMode={switchMode} />

      <section className="stack tight" aria-labelledby="details">
        <h3 id="details">1. The site</h3>
        <KeepForm action={prepareSite} key={`details:${row?.updated_at}`}>
          {brandField}
          <label className="wide">
            Headline of the home page <span className="hint">What the site helps a reader do. Seven words or fewer read best.</span>
            <input type="text" name="tagline" maxLength={90} defaultValue={brand.profile?.tagline ?? ""} placeholder="For example: Choose video software without the sales talk" />
          </label>
          <label>Who runs the site <span className="hint">Your name or company. Shown on the legal pages.</span><input type="text" name="operator" maxLength={120} defaultValue={brand.profile?.operator ?? ""} /></label>
          <label>Contact email <span className="hint">Shown to the public.</span><input type="email" name="email" maxLength={120} defaultValue={brand.profile?.email ?? ""} /></label>
          <label className="wide">Postal address <span className="hint">Shown to the public on the legal pages. Use a business address if you have one.</span><input type="text" name="address" maxLength={300} defaultValue={brand.profile?.address ?? ""} /></label>
          <label className="wide">
            Your affiliate link for {offer?.name ?? "the product"}
            <span className="hint">Copy it from the platform. Every button goes through it and is counted. If your account comes later, enter the product's ordinary page for now.</span>
            <input type="url" name="affiliate_link" defaultValue={offer?.affiliate_link ?? ""} placeholder="https://" />
          </label>
          <fieldset className="wide stack tight">
            <legend>Look <span className="hint">Suggested for your niche: {THEMES[suggested].label}.</span></legend>
            <div className="looks">
              {THEME_KEYS.map((key) => {
                const look = THEMES[key];
                return (
                  <label key={key} className="look" style={{ background: look.paper, color: look.text }}>
                    <span><input type="radio" name="theme" value={key} defaultChecked={key === theme} /> <strong style={{ color: look.ink }}>{look.label}</strong></span>
                    <span className="hint" style={{ color: look.muted }}>For {look.suits}</span>
                    <span className="lookline" style={{ background: look.accent }} />
                  </label>
                );
              })}
            </div>
          </fieldset>
          <div className="wide"><button type="submit">{typed.length ? "Save" : "Save and prepare my pages"}</button></div>
        </KeepForm>
      </section>

      {typed.length ? (
        <section className="stack tight" aria-labelledby="pages">
          <h3 id="pages">2. Finish each page</h3>
          <p>Each draft already holds the facts you confirmed in Step 6. Open a page, finish it with your assistant, read it, and add a note of your own.</p>
          <ul className="rows">
            {typed.map((page) => {
              const type = PAGE_TYPES[page.page_type!];
              const left = unfinished(page.draft_body);
              const needsNote = type.needsNote && !/\[\[note:/.test(page.draft_body);
              return (
                <li key={page.id} data-page={page.page_type}>
                  <div className="split">
                    <div>
                      <Link href={`${wizardPath(brandId)}/site/${page.id}`}><strong>{type.label}</strong></Link>
                      <div className="hint">{page.title}. {countWords(page.draft_body)} words.{needsNote ? " Needs a note of your own." : ""}</div>
                    </div>
                    <span className={`status ${left ? "draft" : needsNote ? "changed" : "published"}`}>{left ? "To finish" : needsNote ? "Add a note" : "Text ready"}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {old.length ? (
        <section className="stack tight">
          <h3>Pages about another product</h3>
          <p>These were made for a product you no longer promote. Delete them before the check in Step 9.</p>
          <ul className="rows">
            {old.map((page) => (
              <li key={page.id}>
                <form action={deleteOldPage} className="split">
                  {brandField}
                  <input type="hidden" name="page_id" value={page.id} />
                  <span>{page.title}</span>
                  <ConfirmButton message={`Delete "${page.title}"? This cannot be undone.`}>Delete</ConfirmButton>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {legal.length ? (
        <section className="stack tight" aria-labelledby="legal">
          <h3 id="legal">3. Legal pages</h3>
          <p>Filled in from the platform's standard texts with your details. Read them; they are your statements to the public.</p>
          <ul className="rows">
            {legal.map((page) => (
              <li key={page.id} data-legal={page.slug}><Link href={`/brands/${brandId}/pages/${page.id}`}>{page.title}</Link></li>
            ))}
          </ul>
          <form action={refreshLegalPages}>
            {brandField}
            <ConfirmButton message="Fill the legal pages in again from the standard texts? Changes you made in their drafts are lost.">Refresh the legal pages</ConfirmButton>
          </form>
          <p className="hint">Use this after you change the name, domain, address or email.</p>
        </section>
      ) : null}
      {typed.length ? <form action={finishSite}>{brandField}<button type="submit">Continue to the check</button></form> : null}
    </WizardFrame>
  );
}
