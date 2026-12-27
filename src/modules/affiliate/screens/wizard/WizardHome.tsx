import Link from "next/link";
import { redirect } from "next/navigation";
import { resumeAt } from "@/core/wizard/wizard";
import { loadWizard, wizardPath } from "@/modules/affiliate/wizard/load";
import { WizardFrame, type WizardPageProps } from "./WizardFrame";

/** The wizard's front door: straight back to the first unfinished step (AW-02), or the whole list with ?all=1. */
export default async function WizardHome({ params, searchParams }: WizardPageProps) {
  const { brandId } = await params;
  const { notice, error, all } = await searchParams;
  const { list } = await loadWizard(brandId);
  const next = resumeAt(list);
  if (next && !all) {
    const query = new URLSearchParams({ ...(notice ? { notice } : {}), ...(error ? { error } : {}) }).toString();
    redirect(`${wizardPath(brandId)}/${next.step.key}${query ? `?${query}` : ""}`);
  }
  return (
    <WizardFrame brandId={brandId} list={list} notice={notice} error={error}>
      <h2>Launch wizard</h2>
      {next ? (
        <p>
          <Link href={`${wizardPath(brandId)}/${next.step.key}`}>Continue with Step {next.position}: {next.step.title}</Link>
        </p>
      ) : (
        <p className="panel">
          You have finished every step that is built so far. Finding and scoring products comes next. Until then, you can
          record a product by hand on the <Link href={`/brands/${brandId}/offers`}>Offers</Link> tab.
        </p>
      )}
    </WizardFrame>
  );
}
