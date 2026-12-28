import { KeepForm } from "@/core/components/KeepForm";
import { ModeNotice } from "@/core/wizard/ModeNotice";
import { findCopied, runCheck } from "@/modules/affiliate/build/actions";
import { loadBuild } from "@/modules/affiliate/build/load";
import type { Finding } from "@/modules/affiliate/build/site-check";
import { RULE_AREAS, RULE_KEYS } from "@/modules/affiliate/platforms/platforms";
import { switchMode } from "@/modules/affiliate/wizard/actions";
import { loadWizard, openStep, wizardPath } from "@/modules/affiliate/wizard/load";
import { Sourced } from "../platforms/Sourced";
import { StepHeading, WizardFrame, type WizardPageProps } from "../wizard/WizardFrame";
import { Findings } from "./Findings";

/** What this site does about each area of the platform's rules. */
const HANDLED: Record<string, string> = {
  domain: "Your domain and name are compared with the product, its seller, its rivals and the platforms.",
  trademark: "Products are named only to describe them. No logo is used.",
  image: "Only your own pictures, or licensed ones with their credit. Never the seller's.",
  price: "No price, discount or bonus may appear. Readers are sent to the official site.",
  disclosure: "Shown at the top of every page about products and beside every button. The page may not pose as neutral.",
  email: "Not used: this site sends no email.",
  paid_ads: "Not used: this site relies on search.",
};

/** Step 9 (AW-13): the whole site against the rules. */
export default async function ComplianceStep({ params, searchParams }: WizardPageProps) {
  const { brandId } = await params;
  const { notice, error } = await searchParams;
  const { supabase, list, rows, chosen, answers } = await loadWizard(brandId);
  const { item } = openStep(brandId, list, rows, "compliance");
  const [{ data: run }, { data: current }, { pages }] = await Promise.all([
    supabase.from("aff_compliance_runs").select("passed, findings, created_at").eq("brand_id", brandId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.rpc("compliance_status", { p_brand: brandId }),
    loadBuild(supabase, brandId, answers("scoring").offer_id),
  ]);
  const findings = (run?.findings ?? []) as Finding[];
  const state = !run ? "none" : current ? "passed" : run.passed ? "changed" : "failed";
  const pageLink = (finding: Finding) => {
    const page = pages.find((candidate) => candidate.id === finding.page_id);
    return page ? (page.page_type ? `${wizardPath(brandId)}/site/${page.id}` : `/brands/${brandId}/pages/${page.id}`) : undefined;
  };

  return (
    <WizardFrame brandId={brandId} list={list} current="compliance" notice={notice} error={error}>
      <StepHeading item={item} />
      <ModeNotice brandId={brandId} item={item} switchMode={switchMode} />
      <section className="panel stack tight" data-check-state={state}>
        <p>
          {{
            none: "The site has not been checked yet.",
            passed: "Passed. Nothing has changed since.",
            changed: "It passed earlier, but something has changed since. Check it again before you publish.",
            failed: `The last check found ${findings.length} thing${findings.length === 1 ? "" : "s"} to correct.`,
          }[state]}
          {run ? <span className="hint block">Last check: {new Date(run.created_at).toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Kolkata" })} (India)</span> : null}
        </p>
        <form action={runCheck}>
          <input type="hidden" name="brand_id" value={brandId} />
          <button type="submit">{run ? "Check the site again" : "Check the site"}</button>
        </form>
      </section>
      {state === "failed" ? <Findings findings={findings} pageLink={pageLink} /> : null}

      <section className="stack tight" aria-labelledby="copied">
        <h3 id="copied">Did any of the seller's sentences slip in?</h3>
        <p>Open the seller's sales page, copy all its text and paste it here. The app looks for the same words in your pages. It does not keep what you paste.</p>
        <KeepForm action={findCopied} key={`copied:${notice}`}>
          <input type="hidden" name="brand_id" value={brandId} />
          <label className="wide">Text of the seller's page <textarea name="seller_text" className="tiny" /></label>
          <div className="wide"><button type="submit" className="quiet">Compare</button></div>
        </KeepForm>
      </section>

      <section className="stack tight" aria-labelledby="rulepack">
        <h3 id="rulepack">{chosen?.name ?? "The platform"}'s rules, and how this site keeps them</h3>
        <div className="scroll">
          <table className="links">
            <thead><tr><th>Area</th><th>Rule</th><th>What the site does</th></tr></thead>
            <tbody>
              {RULE_KEYS.map((area) => {
                const rule = chosen?.aff_platform_rules.find((candidate) => candidate.area === area);
                return (
                  <tr key={area} data-area={area}>
                    <th scope="row">{RULE_AREAS[area]}</th>
                    <td><Sourced value={rule?.rule} source={rule?.source_url} checked={rule?.last_checked} note={rule?.rule ? null : "No published rule was found, so the stricter course is taken."} /></td>
                    <td>{HANDLED[area]}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="hint">The check reads wording and structure. It cannot tell whether a statement is true, and it is not legal advice.</p>
      </section>
    </WizardFrame>
  );
}
