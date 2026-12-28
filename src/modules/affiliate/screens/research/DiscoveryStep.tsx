import { CopyText } from "@/core/components/CopyText";
import { KeepForm } from "@/core/components/KeepForm";
import { ModeNotice } from "@/core/wizard/ModeNotice";
import { addCandidate, finishDiscovery, pasteCandidates, removeCandidate, saveNiche, saveNicheIdeas } from "@/modules/affiliate/research/actions";
import { CANDIDATE_HEADER } from "@/modules/affiliate/research/candidates";
import { METRICS } from "@/modules/affiliate/research/factors";
import { loadCandidates } from "@/modules/affiliate/research/load";
import { nicheWarnings, type NicheIdea } from "@/modules/affiliate/research/niches";
import { candidatePrompt, nichePrompt } from "@/modules/affiliate/research/prompts";
import { switchMode } from "@/modules/affiliate/wizard/actions";
import { loadWizard, openStep } from "@/modules/affiliate/wizard/load";
import type { ProfileAnswers } from "@/modules/affiliate/wizard/profile";
import { Sourced } from "../platforms/Sourced";
import { StepHeading, WizardFrame, type WizardPageProps } from "../wizard/WizardFrame";
import { UnreadLines } from "./UnreadLines";

/** Step 4 (AW-08): a niche, then at least three candidate products. */
export default async function DiscoveryStep({ params, searchParams }: WizardPageProps) {
  const { brandId } = await params;
  const { notice, error } = await searchParams;
  const { supabase, list, rows, chosen, answers } = await loadWizard(brandId);
  const { item, row } = openStep(brandId, list, rows, "discovery");
  const candidates = await loadCandidates(supabase, brandId);
  const saved = answers("discovery") as { niche?: string; ideas?: NicheIdea[]; unread?: unknown };
  const ideas = saved.ideas ?? [];
  const warnings = nicheWarnings(saved.niche ?? "");
  const assisted = item.mode === "assisted";
  const platform = chosen?.name ?? "the platform";
  const today = new Date().toISOString().slice(0, 10);
  const brandField = <input type="hidden" name="brand_id" value={brandId} />;
  const sourceFields = (
    <>
      <label>
        Page the figures come from
        <input type="url" name="source_url" placeholder="https://" />
      </label>
      <label>
        Date you copied them
        <input type="date" name="checked_on" max={today} defaultValue={today} />
      </label>
    </>
  );

  return (
    <WizardFrame brandId={brandId} list={list} current="discovery" notice={notice} error={error}>
      <StepHeading item={item} />
      <ModeNotice brandId={brandId} item={item} switchMode={switchMode} />

      <section className="stack tight" aria-labelledby="niche">
        <h3 id="niche">1. Choose a niche</h3>
        <p>A niche is the one subject your site covers. It should hold several products, so one weak product does not sink the site.</p>
        {assisted ? (
          <>
            <CopyText label="Ask your assistant for ideas: copy this and paste it into Claude or ChatGPT" text={nichePrompt(answers("profile") as ProfileAnswers, platform)} />
            <KeepForm action={saveNicheIdeas} key={`ideas:${ideas.length}:${row?.updated_at}`}>
              {brandField}
              <label className="wide">
                Paste its answer
                <textarea name="ideas" className="tiny" />
              </label>
              <div className="wide"><button type="submit" className="quiet">Show the ideas</button></div>
            </KeepForm>
          </>
        ) : null}
        <KeepForm action={saveNiche} key={`niche:${saved.niche}:${ideas.length}`}>
          {brandField}
          {ideas.length ? (
            <fieldset className="wide stack tight">
              <legend>Ideas from your assistant <span className="hint">These are opinions, not measured facts.</span></legend>
              {ideas.map((idea) => (
                <label key={idea.niche} className="confirm">
                  <input type="radio" name="idea" value={idea.niche} defaultChecked={idea.niche === saved.niche} />
                  <span><strong>{idea.niche}</strong> {idea.why}</span>
                </label>
              ))}
            </fieldset>
          ) : null}
          <label className="wide">
            {ideas.length ? "Or type your own" : "Your niche"}
            <input type="text" name="niche" maxLength={80} defaultValue={ideas.some((idea) => idea.niche === saved.niche) ? "" : saved.niche ?? ""} placeholder="For example: video making software" />
          </label>
          <div className="wide"><button type="submit">Save niche</button></div>
        </KeepForm>
        {saved.niche ? <p data-niche>Your niche: <strong>{saved.niche}</strong></p> : null}
        {warnings.map((warning) => <p key={warning} className="error" data-warning><strong>Think twice about this niche.</strong> {warning}</p>)}
      </section>

      <section className="stack tight" aria-labelledby="products">
        <h3 id="products">2. List candidate products</h3>
        <ol className="guide">
          <li className="panel">
            Sign in to {platform} on its own site and open its marketplace or product list.
            {chosen?.website_url ? <> <a href={chosen.website_url} target="_blank" rel="noopener noreferrer">Open {new URL(chosen.website_url).hostname}</a></> : null}
          </li>
          <li className="panel">Search for your niche. Pick 3 to 15 products that a reader of your site would buy.</li>
          <li className="panel">{assisted ? "Select the listings on the page and copy them. Use the prepared text below to turn them into a table, then paste the table." : "Enter each product in the form below. Leave a figure blank if it is not shown."}</li>
        </ol>
        {assisted ? (
          <>
            <CopyText label="Prepared text for turning copied listings into a table" text={candidatePrompt()} />
            <KeepForm action={pasteCandidates} key={`paste:${row?.updated_at}`}>
              {brandField}
              <label className="wide">
                Paste the table <span className="hint">The first line names the columns: {CANDIDATE_HEADER}. Copying from a spreadsheet works too.</span>
                <textarea name="table" className="short" />
              </label>
              {sourceFields}
              <div className="wide"><button type="submit">Add these products</button></div>
            </KeepForm>
            <UnreadLines lines={saved.unread} />
          </>
        ) : (
          <KeepForm action={addCandidate} key={`one:${candidates.length}`}>
            {brandField}
            <label>Product name <input type="text" name="name" maxLength={120} /></label>
            <label>Seller <span className="hint">The seller's nickname on the platform.</span><input type="text" name="seller_ref" maxLength={80} /></label>
            <label className="wide">Sales page <input type="url" name="sales_page_url" placeholder="https://" /></label>
            <label>Gravity <input type="text" inputMode="decimal" name="gravity" /></label>
            <label>{METRICS.payout.label} <input type="text" inputMode="decimal" name="payout" /></label>
            <label>Earnings per click (US$) <input type="text" inputMode="decimal" name="epc" /></label>
            <label>Conversion rate (%) <input type="text" inputMode="decimal" name="conversion_rate" /></label>
            <label>
              Pays again on repeat payments?
              <select name="recurring" defaultValue=""><option value="">Unknown</option><option value="yes">Yes</option><option value="no">No</option></select>
            </label>
            <label>{METRICS.refund_rate.label} <input type="text" inputMode="decimal" name="refund_rate" /></label>
            {sourceFields}
            <div className="wide"><button type="submit">Add this product</button></div>
          </KeepForm>
        )}

        <h3>Your list ({candidates.length})</h3>
        {candidates.length ? (
          <div className="scroll">
            <table className="links">
              <thead><tr><th>Product</th><th>Gravity</th><th>Average commission</th><th /></tr></thead>
              <tbody>
                {candidates.map((product) => {
                  const fact = (metric: "gravity" | "payout") => product.aff_facts.find((candidate) => candidate.metric === metric);
                  return (
                    <tr key={product.id} data-candidate={product.name}>
                      <td>
                        <strong>{product.name}</strong>
                        {product.sales_page_url ? <span className="hint block"><a href={product.sales_page_url} target="_blank" rel="noopener noreferrer nofollow">Sales page</a></span> : null}
                      </td>
                      {(["gravity", "payout"] as const).map((metric) => (
                        <td key={metric}>
                          <Sourced value={fact(metric)?.value == null ? null : METRICS[metric].show(Number(fact(metric)!.value))} source={fact(metric)?.source_url} checked={fact(metric)?.checked_on} />
                        </td>
                      ))}
                      <td>
                        {product.status === "approved" ? <span className="status published">Approved</span> : (
                          <form action={removeCandidate}>
                            {brandField}
                            <input type="hidden" name="offer_id" value={product.id} />
                            <button type="submit" className="quiet" aria-label={`Remove ${product.name}`}>Remove</button>
                          </form>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <p className="panel empty">No products yet. Add at least three, so there is something to choose between.</p>}
        <form action={finishDiscovery}>{brandField}<button type="submit">Continue to scoring</button></form>
      </section>
    </WizardFrame>
  );
}
