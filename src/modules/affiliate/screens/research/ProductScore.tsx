import Link from "next/link";
import { notFound } from "next/navigation";
import { KeepForm } from "@/core/components/KeepForm";
import { approveProduct, saveChecks, saveFacts } from "@/modules/affiliate/research/actions";
import { CHECK_KEYS, CHECKS, METRIC_KEYS, METRICS } from "@/modules/affiliate/research/factors";
import { loadCandidates, scoreCandidate } from "@/modules/affiliate/research/load";
import { loadSearchConfig } from "@/modules/affiliate/research/search-config";
import { VERDICTS } from "@/modules/affiliate/research/search-score";
import { loadWizard, openStep, wizardPath } from "@/modules/affiliate/wizard/load";
import { Sourced } from "../platforms/Sourced";
import { WizardFrame } from "../wizard/WizardFrame";

const LEVELS = <><option value="">Choose…</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></>;

/** Step 5, one product (AW-09): its figures, the four rejection checks, and the decision. */
export default async function ProductScore({
  params, searchParams,
}: {
  params: Promise<{ brandId: string; offerId: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const { brandId, offerId } = await params;
  const { notice, error } = await searchParams;
  const { supabase, brand, list, rows } = await loadWizard(brandId);
  openStep(brandId, list, rows, "scoring");
  const [candidates, config, { data: rules }] = await Promise.all([
    loadCandidates(supabase, brandId),
    loadSearchConfig(supabase, brand.client_id as string, brandId),
    supabase.from("offer_rules").select("terms_url, compliance_risk, seller_restrictions, rules").eq("offer_id", offerId).maybeSingle(),
  ]);
  const product = candidates.find((candidate) => candidate.id === offerId);
  if (!product) notFound();
  const result = scoreCandidate(product, config);
  const fact = (metric: string) => product.aff_facts.find((row) => row.metric === metric);
  const check = (key: string) => product.aff_offer_checks.find((row) => row.check_key === key);
  const today = new Date().toISOString().slice(0, 10);
  const approved = product.status === "approved";
  const ids = (
    <>
      <input type="hidden" name="brand_id" value={brandId} />
      <input type="hidden" name="offer_id" value={offerId} />
    </>
  );

  return (
    <WizardFrame brandId={brandId} list={list} current="scoring" notice={notice} error={error}>
      <div>
        <p className="crumbs"><Link href={`${wizardPath(brandId)}/scoring`}>All products</Link></p>
        <h2>{product.name}</h2>
        {product.sales_page_url ? <p><a href={product.sales_page_url} target="_blank" rel="noopener noreferrer nofollow">Open the sales page</a></p> : null}
      </div>

      <section className="panel offer" data-verdict={result.verdict}>
        <div className="score">{result.confidence ? result.score : "–"}<small>out of 100</small></div>
        <div>
          <h3><span className={`tag ${VERDICTS[result.verdict].tag}`}>{approved ? "Approved" : VERDICTS[result.verdict].label}</span></h3>
          <p>
            {result.confidence}% of the information is known.
            {result.low !== result.high ? ` The full score could end between ${result.low} and ${result.high}.` : ""}
            {result.found.length ? ` Reason to reject: ${result.found.map((key) => CHECKS[key].label.toLowerCase()).join("; ")}.` : ""}
          </p>
        </div>
      </section>

      <div className="scroll">
        <table className="links">
          <thead><tr><th>What was looked at</th><th>Weight</th><th>Points</th><th>Why</th></tr></thead>
          <tbody>
            {result.metrics.map((metric) => (
              <tr key={metric.metric} data-metric={metric.metric}>
                <th scope="row">{METRICS[metric.metric].label}</th>
                <td>{metric.weight}</td>
                <td>{metric.score ?? <span className="unknownvalue">Unknown</span>}</td>
                <td>{metric.score === undefined ? <span className="hint">{metric.reason}</span> : <Sourced value={metric.reason} source={fact(metric.metric)?.source_url} checked={fact(metric.metric)?.checked_on} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="stack tight" aria-labelledby="figures">
        <h3 id="figures">1. Fill in the figures</h3>
        <p>Enter only what you have seen on a page. Leave a figure blank if you cannot find it: blank means Unknown.</p>
        <KeepForm action={saveFacts} className="stack tight" key={`facts:${JSON.stringify(product.aff_facts)}`}>
          {ids}
          {METRIC_KEYS.map((metric) => {
            const info = METRICS[metric];
            const row = fact(metric);
            const value = row?.value == null ? "" : String(Number(row.value));
            return (
              <fieldset key={metric} className="panel grid" data-field={metric}>
                <legend>{info.label}</legend>
                <p className="hint wide">
                  {info.find}{info.link ? <> <a href={info.link} target="_blank" rel="noopener noreferrer">Open {new URL(info.link).hostname}</a></> : null}
                </p>
                <label>
                  What you found
                  {metric === "recurring" ? (
                    <select name="recurring_value" defaultValue={value}><option value="">Unknown</option><option value="1">Yes</option><option value="0">No</option></select>
                  ) : (
                    <input type="text" inputMode="decimal" name={`${metric}_value`} defaultValue={value} placeholder="Blank = Unknown" />
                  )}
                </label>
                <label>Date checked <input type="date" name={`${metric}_checked`} max={today} defaultValue={row?.checked_on ?? today} /></label>
                <label className="wide">Page where you found it <input type="url" name={`${metric}_source`} defaultValue={row?.source_url ?? ""} placeholder="https://" /></label>
              </fieldset>
            );
          })}
          <div><button type="submit">Save figures</button></div>
        </KeepForm>
      </section>

      <section className="stack tight" aria-labelledby="checks">
        <h3 id="checks">2. Look for reasons to reject</h3>
        <p>One of these is enough to reject the product, whatever its score. All four must be clear before you can approve it.</p>
        <KeepForm action={saveChecks} className="stack tight" key={`checks:${JSON.stringify(product.aff_offer_checks)}`}>
          {ids}
          {CHECK_KEYS.map((key) => (
            <fieldset key={key} className="panel grid" data-check={key}>
              <legend>{CHECKS[key].label}</legend>
              <p className="hint wide">{CHECKS[key].find}</p>
              <label>
                What you found
                <select name={`${key}_result`} defaultValue={check(key)?.result ?? "unknown"}>
                  <option value="unknown">Not looked into yet</option>
                  <option value="clear">Clear: I looked and did not find this</option>
                  <option value="found">Found: this applies</option>
                </select>
              </label>
              <label>Date checked <input type="date" name={`${key}_checked`} max={today} defaultValue={check(key)?.checked_on ?? today} /></label>
              <label className="wide">Page you looked at <input type="url" name={`${key}_source`} defaultValue={check(key)?.source_url ?? ""} placeholder="https://" /></label>
            </fieldset>
          ))}
          <div><button type="submit">Save checks</button></div>
        </KeepForm>
      </section>

      <section className="stack tight" aria-labelledby="approve">
        <h3 id="approve">3. Read the seller's terms and approve</h3>
        <KeepForm action={approveProduct} key={`approve:${product.status}:${result.confidence}:${result.score}:${result.open.length}:${result.found.length}`}>
          {ids}
          <label className="wide">
            Page with the seller's affiliate terms
            <input type="url" name="terms_url" defaultValue={rules?.terms_url ?? ""} placeholder="https://" />
          </label>
          <label>
            Claims risk <span className="hint">High if the product touches health, money or results.</span>
            <select name="compliance_risk" defaultValue={rules?.compliance_risk ?? ""}>{LEVELS}</select>
          </label>
          <label>
            How strict the seller is <span className="hint">High if many ways of promoting are banned.</span>
            <select name="seller_restrictions" defaultValue={rules?.seller_restrictions ?? ""}>{LEVELS}</select>
          </label>
          <label className="wide">
            The seller's rules, in your own words, one on each line <span className="hint">For example: do not use the product name in a domain.</span>
            <textarea name="rules" className="tiny" defaultValue={((rules?.rules ?? []) as { rule?: string }[]).map((rule) => rule.rule ?? "").filter(Boolean).join("\n")} />
          </label>
          <label className="wide confirm"><input type="checkbox" name="read_terms" value="yes" /> I have read the seller's terms, and a review site that uses search traffic is allowed</label>
          <div className="wide"><button type="submit">{approved ? "Save and keep this product" : "Approve this product"}</button></div>
        </KeepForm>
      </section>
    </WizardFrame>
  );
}
