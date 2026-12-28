import Link from "next/link";
import { KeepForm } from "@/core/components/KeepForm";
import { ModeNotice } from "@/core/wizard/ModeNotice";
import { resetWeights, saveWeights } from "@/modules/affiliate/research/actions";
import { CHECKS, FACTOR_KEYS, FACTORS, METRICS } from "@/modules/affiliate/research/factors";
import { loadCandidates, scoreCandidate } from "@/modules/affiliate/research/load";
import { loadSearchConfig } from "@/modules/affiliate/research/search-config";
import { MINIMUM_CONFIDENCE, nextToFind, rank, VERDICTS, type SearchScore } from "@/modules/affiliate/research/search-score";
import { switchMode } from "@/modules/affiliate/wizard/actions";
import { loadWizard, openStep, wizardPath } from "@/modules/affiliate/wizard/load";
import { StepHeading, WizardFrame, type WizardPageProps } from "../wizard/WizardFrame";

function nextAction(result: SearchScore): string {
  if (result.found.length) return CHECKS[result.found[0]].label;
  const next = nextToFind(result);
  if (result.verdict === "not_enough" && next) return `Find: ${METRICS[next].label}`;
  if (result.verdict === "checks_open") return `Answer ${result.open.length} rejection check${result.open.length === 1 ? "" : "s"}`;
  if (result.verdict === "weak") return "Below the minimum score";
  return "Read the seller's terms and approve";
}

/** Step 5 (AW-09): the candidates, ranked. */
export default async function ScoringStep({ params, searchParams }: WizardPageProps) {
  const { brandId } = await params;
  const { notice, error } = await searchParams;
  const { supabase, brand, list, rows, answers } = await loadWizard(brandId);
  const { item } = openStep(brandId, list, rows, "scoring");
  const config = await loadSearchConfig(supabase, brand.client_id as string, brandId);
  const ranked = rank((await loadCandidates(supabase, brandId)).map((product) => ({ product, result: scoreCandidate(product, config) })));
  const best = ranked.find(({ result }) => result.verdict === "ready");
  const approved = ranked.find(({ product }) => product.id === answers("scoring").offer_id && product.status === "approved");

  return (
    <WizardFrame brandId={brandId} list={list} current="scoring" notice={notice} error={error}>
      <StepHeading item={item} />
      <ModeNotice brandId={brandId} item={item} switchMode={switchMode} />
      <p className="panel" data-recommend={best?.product.name ?? "none"}>
        {approved ? <><strong>Your product is {approved.product.name}.</strong> Approving another one replaces it. </> : null}
        {best ? (
          <><strong>Recommended: {best.product.name}</strong>, with {best.result.score} out of 100. It is the highest score among the products with enough information and no reason to reject.</>
        ) : (
          <><strong>No recommendation yet.</strong> A product is recommended only when at least {MINIMUM_CONFIDENCE}% of its information is known and all four rejection checks are clear. Open the most promising product and fill in what is missing.</>
        )}
      </p>
      <div className="scroll">
        <table className="links">
          <thead><tr><th>Product</th><th>Score</th><th>Known</th><th>Result</th><th>Next</th></tr></thead>
          <tbody>
            {ranked.map(({ product, result }) => (
              <tr key={product.id} data-product={product.name} data-verdict={result.verdict}>
                <td><Link href={`${wizardPath(brandId)}/scoring/${product.id}`}>{product.name}</Link></td>
                <td>
                  <span className="score">{result.confidence ? result.score : "–"}</span>
                  {result.low !== result.high ? <span className="hint block">could end between {result.low} and {result.high}</span> : null}
                </td>
                <td>{result.confidence}%</td>
                <td><span className={`tag ${VERDICTS[result.verdict].tag}`}>{product.status === "approved" ? "Approved" : VERDICTS[result.verdict].label}</span></td>
                <td>{product.status === "approved" ? "" : nextAction(result)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">The score covers only what is known. An unknown figure is never guessed: it lowers the Known column instead.</p>

      <details>
        <summary>Change how the score is weighted</summary>
        <div className="stack tight">
          <p>The eight weights must total 100. They apply to this brand only. {config.own ? "This brand uses its own weights." : "This brand uses the standard weights."}</p>
          <KeepForm action={saveWeights} key={JSON.stringify(config.weights)}>
            <input type="hidden" name="brand_id" value={brandId} />
            {FACTOR_KEYS.map((key) => (
              <label key={key}>{FACTORS[key].label} <input type="number" name={`weight_${key}`} min={0} max={100} step={1} defaultValue={config.weights[key]} /></label>
            ))}
            <div className="wide"><button type="submit">Save weights</button></div>
          </KeepForm>
          {config.own ? (
            <form action={resetWeights}><input type="hidden" name="brand_id" value={brandId} /><button type="submit" className="quiet">Use the standard weights</button></form>
          ) : null}
        </div>
      </details>
    </WizardFrame>
  );
}
