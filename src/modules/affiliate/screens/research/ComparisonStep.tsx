import { redirect } from "next/navigation";
import { CopyText } from "@/core/components/CopyText";
import { KeepForm } from "@/core/components/KeepForm";
import { ModeNotice } from "@/core/wizard/ModeNotice";
import { finishComparison, pasteComparison, removeRival, saveComparisonProduct } from "@/modules/affiliate/research/actions";
import {
  comparisonProblems, CRITERIA, CRITERION_KEYS, MAXIMUM_RIVALS, MINIMUM_RIVALS, type ComparisonProduct,
} from "@/modules/affiliate/research/comparison";
import { loadComparison } from "@/modules/affiliate/research/load";
import { comparisonPrompt } from "@/modules/affiliate/research/prompts";
import { switchMode } from "@/modules/affiliate/wizard/actions";
import { loadWizard, openStep, wizardPath } from "@/modules/affiliate/wizard/load";
import type { ProfileAnswers } from "@/modules/affiliate/wizard/profile";
import { Sourced } from "../platforms/Sourced";
import { StepHeading, WizardFrame, type WizardPageProps } from "../wizard/WizardFrame";
import { UnreadLines } from "./UnreadLines";

/** Step 6 (AW-10): the chosen product beside three to five real rivals. */
export default async function ComparisonStep({ params, searchParams }: WizardPageProps) {
  const { brandId } = await params;
  const { notice, error } = await searchParams;
  const { supabase, list, rows, answers } = await loadWizard(brandId);
  const { item, row } = openStep(brandId, list, rows, "comparison");
  const { data: offer } = await supabase
    .from("offers").select("id, name, status, sales_page_url").eq("brand_id", brandId).eq("id", String(answers("scoring").offer_id ?? "")).maybeSingle();
  if (offer?.status !== "approved") redirect(`${wizardPath(brandId)}/scoring?error=${encodeURIComponent("Approve a product first.")}`);
  const products = await loadComparison(supabase, offer.id);
  const problems = comparisonProblems(products, offer.name);
  const rivals = products.filter((product) => product.position > 0).length;
  const brandField = <input type="hidden" name="brand_id" value={brandId} />;

  const productForm = (product: ComparisonProduct | null, name: string) => (
    <KeepForm action={saveComparisonProduct} className="stack tight" key={JSON.stringify(product ?? [name, products.length])}>
      {brandField}
      <div className="panel grid">
        <label>
          Product name
          <input type="text" name="name" maxLength={120} defaultValue={name} readOnly={Boolean(name)} />
        </label>
        <label>Its website <input type="url" name="website_url" defaultValue={product?.website_url ?? ""} placeholder="https://" /></label>
      </div>
      {CRITERION_KEYS.map((criterion) => {
        const fact = product?.aff_comparison_facts.find((candidate) => candidate.criterion === criterion);
        return (
          <fieldset key={criterion} className="panel grid" data-criterion={criterion}>
            <legend>{CRITERIA[criterion].label}</legend>
            <p className="hint wide">{CRITERIA[criterion].hint}</p>
            <label className="wide">What you found <textarea name={`${criterion}_value`} className="tiny" maxLength={600} defaultValue={fact?.value ?? ""} placeholder="Blank = Unknown" /></label>
            <label className="wide">Page where you found it <input type="url" name={`${criterion}_source`} defaultValue={fact?.source_url ?? ""} placeholder="https://" /></label>
            {fact?.source_url ? <p className="wide"><a href={fact.source_url} target="_blank" rel="noopener noreferrer nofollow">Open this source</a></p> : null}
            <label className="wide confirm"><input type="checkbox" name={`${criterion}_confirmed`} value="yes" defaultChecked={fact?.confirmed ?? false} /> I opened this page and it says so</label>
          </fieldset>
        );
      })}
      <div><button type="submit">Save {name || "this product"}</button></div>
    </KeepForm>
  );

  return (
    <WizardFrame brandId={brandId} list={list} current="comparison" notice={notice} error={error}>
      <StepHeading item={item} />
      <ModeNotice brandId={brandId} item={item} switchMode={switchMode} />
      <p>
        Your product: <strong>{offer.name}</strong>. Compare it with {MINIMUM_RIVALS} to {MAXIMUM_RIVALS} real alternatives, fairly. Your site will also
        have to say which product pays you: a comparison must not pose as neutral.
      </p>

      {item.mode === "assisted" ? (
        <section className="stack tight" aria-labelledby="ask">
          <h3 id="ask">Ask your assistant to research it</h3>
          <CopyText label="Copy this into an assistant that can search the web" text={comparisonPrompt(offer.name, offer.sales_page_url, (answers("profile") as ProfileAnswers).market)} />
          <KeepForm action={pasteComparison} key={`paste:${row?.updated_at}`}>
            {brandField}
            <label className="wide">
              Paste its answer <span className="hint">One fact on each line: Product | Criterion | Fact | Source</span>
              <textarea name="lines" className="short" />
            </label>
            <div className="wide"><button type="submit">Add these facts</button></div>
          </KeepForm>
          <p className="hint">Assistants make mistakes. Pasted facts stay unconfirmed until you open each source yourself.</p>
          <UnreadLines lines={row?.answers.unread} />
        </section>
      ) : null}

      {products.length ? (
        <section className="stack tight" aria-labelledby="table">
          <h3 id="table">The comparison</h3>
          <div className="scroll">
            <table className="links compare">
              <thead>
                <tr>
                  <td />
                  {products.map((product) => <th key={product.id} scope="col">{product.name}<span className="hint block">{product.position ? "Rival" : "Your product"}</span></th>)}
                </tr>
              </thead>
              <tbody>
                {CRITERION_KEYS.map((criterion) => (
                  <tr key={criterion}>
                    <th scope="row">{CRITERIA[criterion].label}</th>
                    {products.map((product) => {
                      const fact = product.aff_comparison_facts.find((candidate) => candidate.criterion === criterion);
                      return (
                        <td key={product.id} data-cell={`${product.name}:${criterion}`}>
                          <Sourced value={fact?.value} source={fact?.source_url} checked={fact?.checked_on} />
                          {fact?.value && !fact.confirmed ? <span className="status changed">Not confirmed</span> : null}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className="stack tight" aria-labelledby="edit">
        <h3 id="edit">Check and complete each product</h3>
        {[{ product: products.find((candidate) => candidate.position === 0) ?? null, name: offer.name as string },
          ...products.filter((candidate) => candidate.position > 0).map((product) => ({ product, name: product.name }))].map(({ product, name }) => (
          <details key={name} data-edit={name}>
            <summary>{name}</summary>
            <div className="stack tight">
              {productForm(product, name)}
              {product && product.position > 0 ? (
                <form action={removeRival}>
                  {brandField}
                  <input type="hidden" name="product_id" value={product.id} />
                  <button type="submit" className="quiet">Remove {name}</button>
                </form>
              ) : null}
            </div>
          </details>
        ))}
        {rivals < MAXIMUM_RIVALS ? <details data-edit="new"><summary>Add a rival by hand</summary>{productForm(null, "")}</details> : null}
      </section>

      {problems.length ? (
        <section className="panel stack tight" data-problems>
          <h3>Still to do</h3>
          <ul>{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
        </section>
      ) : null}
      <form action={finishComparison}>{brandField}<button type="submit">Finish the comparison</button></form>
    </WizardFrame>
  );
}
