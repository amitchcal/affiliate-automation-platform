import Link from "next/link";
import { notFound } from "next/navigation";
import { CopyText } from "@/core/components/CopyText";
import { KeepForm } from "@/core/components/KeepForm";
import { addNote, addPicture, pastePage, removeBlock, savePage } from "@/modules/affiliate/build/actions";
import { buildContext, loadBuild } from "@/modules/affiliate/build/load";
import { PAGE_TYPES, pagePrompt } from "@/modules/affiliate/build/page-types";
import { checkSite, type Snapshot } from "@/modules/affiliate/build/site-check";
import { themeStyle } from "@/modules/affiliate/build/themes";
import { PageArticle } from "@/modules/affiliate/public-site/PageArticle";
import "@/modules/affiliate/public-site/fonts";
import "@/modules/affiliate/public-site/site.css";
import { longDate, type PageMedia } from "@/modules/affiliate/site/media";
import { loadWizard, openStep, wizardPath } from "@/modules/affiliate/wizard/load";
import { WizardFrame } from "../wizard/WizardFrame";
import { PictureFields } from "./PictureFields";
import { Findings } from "./Findings";

/** Step 8, one page (AW-12, AW-15): the prompt, the text, notes of the owner's own, and the page as visitors will see it. */
export default async function SitePageStep({
  params, searchParams,
}: {
  params: Promise<{ brandId: string; pageId: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const { brandId, pageId } = await params;
  const { notice, error } = await searchParams;
  const { supabase, list, rows, answers } = await loadWizard(brandId);
  const { item } = openStep(brandId, list, rows, "site");
  const build = await loadBuild(supabase, brandId, answers("scoring").offer_id);
  const { brand, offer, site } = build;
  const page = build.pages.find((candidate) => candidate.id === pageId && candidate.page_type);
  if (!page?.page_type) notFound();
  const type = PAGE_TYPES[page.page_type];
  const [ctx, { data: notes }, { data: images }, { data: snapshot }] = await Promise.all([
    buildContext(supabase, build),
    supabase.from("aff_original_notes").select("id, kind, note, happened_on, image_id, evidence_url").eq("brand_id", brandId),
    supabase.from("aff_images").select("id, alt, credit, source_url, width, height").eq("brand_id", brandId),
    supabase.rpc("read_compliance_snapshot", { p_brand: brandId }), // Empty for a viewer.
  ]);
  const media: PageMedia = { notes: ((notes ?? []) as PageMedia["notes"]).filter((note) => page.draft_body.includes(`[[note:${note.id}]]`)), images: (images ?? []) as PageMedia["images"] };
  const onPage = [
    ...media.notes.map((note) => ({ block: `note:${note.id}`, label: `${note.kind === "test" ? "Test" : "Observation"}, ${longDate(note.happened_on)}`, text: note.note })),
    ...media.images.filter((image) => page.draft_body.includes(`[[image:${image.id}]]`)).map((image) => ({ block: `image:${image.id}`, label: "Picture", text: image.alt })),
  ];
  const row = (snapshot as { snapshot: Snapshot }[] | null)?.[0];
  const findings = row ? checkSite(row.snapshot).filter((finding) => finding.page_id === page.id) : [];
  const base = `/site/${brand.domain}`;
  const ids = (
    <>
      <input type="hidden" name="brand_id" value={brandId} />
      <input type="hidden" name="page_id" value={page.id} />
    </>
  );

  return (
    <WizardFrame brandId={brandId} list={list} current="site" notice={notice} error={error}>
      <div>
        <p className="crumbs"><Link href={`${wizardPath(brandId)}/site`}>All pages</Link></p>
        <h2>{type.label}</h2>
        <p className="lede">{type.about}</p>
      </div>

      {item.mode === "assisted" && ctx ? (
        <section className="stack tight" aria-labelledby="ask">
          <h3 id="ask">1. Finish it with your assistant</h3>
          <CopyText label="Copy this into Claude or ChatGPT" text={pagePrompt(page.page_type, ctx, page)} />
          <KeepForm action={pastePage} key={`paste:${page.updated_at}`}>
            {ids}
            <label className="wide">Paste its whole answer <span className="hint">It replaces the text below. Your notes stay.</span><textarea name="answer" className="short" /></label>
            <div className="wide"><button type="submit">Fill in the page</button></div>
          </KeepForm>
        </section>
      ) : null}

      <section className="stack tight" aria-labelledby="edit">
        <h3 id="edit">{item.mode === "assisted" ? "2. Read and correct it" : "1. Write the page"}</h3>
        <p>You are responsible for what it says. Check each fact against its source, and replace every line that starts with [Write:.</p>
        <KeepForm action={savePage} key={`edit:${page.updated_at}`}>
          {ids}
          <label className="wide">Title <input type="text" name="title" maxLength={150} defaultValue={page.title} /></label>
          <label className="wide">Summary <span className="hint">One or two sentences under the title and on the home page.</span><input type="text" name="summary" maxLength={400} defaultValue={page.summary} /></label>
          <label>Search title <span className="hint">20 to 65 characters. The blue line in Google.</span><input type="text" name="meta_title" maxLength={120} defaultValue={page.meta_title} /></label>
          <label>Search description <span className="hint">70 to 165 characters.</span><input type="text" name="meta_description" maxLength={320} defaultValue={page.meta_description} /></label>
          <label className="wide">
            Text
            <span className="hint">## starts a heading, - a list item. **bold**, [words](https://address), [words](/page). {type.kind === "offer" ? "[[cta:Button words]] alone on a line is the affiliate button." : ""}</span>
            <textarea name="body" defaultValue={page.draft_body} />
          </label>
          <div className="wide"><button type="submit">Save draft</button></div>
        </KeepForm>
      </section>

      <section className="stack tight" aria-labelledby="own">
        <h3 id="own">{item.mode === "assisted" ? "3" : "2"}. Add something only you can</h3>
        <p>
          {type.needsNote ? "This page needs at least one note of your own before it can pass the check. " : ""}
          Good notes are small and true: what you saw on the seller's page, what support answered, how long one task took. Save your text above first.
        </p>
        {onPage.length ? (
          <ul className="rows">
            {onPage.map((entry) => (
              <li key={entry.block} data-block={entry.block.split(":")[0]}>
                <form action={removeBlock} className="split">
                  {ids}
                  <input type="hidden" name="block" value={entry.block} />
                  <span><strong>{entry.label}.</strong> {entry.text.slice(0, 140)}</span>
                  <button type="submit" className="quiet">Remove</button>
                </form>
              </li>
            ))}
          </ul>
        ) : null}
        <KeepForm action={addNote} key={`note:${onPage.length}`}>
          {ids}
          <label>
            Kind of note
            <select name="kind" defaultValue="observation">
              <option value="observation">Something I noticed or asked</option>
              <option value="test">Something I tried with the product</option>
            </select>
          </label>
          <label>Day it happened <input type="date" name="happened_on" max={new Date().toISOString().slice(0, 10)} /></label>
          <label className="wide">Your note <span className="hint">At least 40 characters, in your own words.</span><textarea name="note" className="tiny" maxLength={1500} /></label>
          <label className="wide">Link that shows it <span className="hint">A test needs this or a picture.</span><input type="url" name="evidence_url" placeholder="https://" /></label>
          <PictureFields />
          <label className="wide confirm"><input type="checkbox" name="true" value="yes" /> This really happened, on that day</label>
          <div className="wide"><button type="submit">Add this note</button></div>
        </KeepForm>
        <details>
          <summary>Add a picture without a note</summary>
          <KeepForm action={addPicture} key={`picture:${onPage.length}`}>
            {ids}
            <PictureFields required />
            <div className="wide"><button type="submit" className="quiet">Add this picture</button></div>
          </KeepForm>
        </details>
      </section>

      {row ? (
        <section className="stack tight" aria-labelledby="found">
          <h3 id="found">What Step 9 would say about this page</h3>
          {findings.length ? <Findings findings={findings} /> : <p className="notice" data-page-clean>Nothing to correct on this page.</p>}
        </section>
      ) : null}

      <section className="stack tight" aria-labelledby="preview">
        <h3 id="preview">As visitors will see it</h3>
        <div className="preview">
          <div className="site" data-themed="yes" style={themeStyle(site?.theme)}>
            <div className="wrap" style={{ paddingTop: 32, paddingBottom: 32 }}>
              <PageArticle page={{ ...page, body: page.draft_body, offer_name: offer?.name ?? null, published_at: null, media }} brand={brand.name} base={base} ctaHref="#preview" />
            </div>
          </div>
        </div>
      </section>
    </WizardFrame>
  );
}
