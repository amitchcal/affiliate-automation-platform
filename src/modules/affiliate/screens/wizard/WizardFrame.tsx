import { StatusMessages } from "@/core/components/StatusMessages";
import { StepList } from "@/core/wizard/StepList";
import type { StepProgress } from "@/core/wizard/wizard";
import { wizardPath } from "@/modules/affiliate/wizard/load";

/** Every wizard screen: the list of steps beside the step itself. */
export function WizardFrame({
  brandId, list, current, notice, error, children,
}: {
  brandId: string;
  list: StepProgress[];
  current?: string;
  notice?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <main className="wizard">
      <StepList base={wizardPath(brandId)} list={list} current={current} />
      <div className="stack">
        <StatusMessages notice={notice} error={error} />
        {children}
      </div>
    </main>
  );
}

export interface WizardPageProps {
  params: Promise<{ brandId: string }>;
  searchParams: Promise<{ notice?: string; error?: string; all?: string }>;
}

export function StepHeading({ item }: { item: StepProgress }) {
  return (
    <div>
      <h2>Step {item.position}: {item.step.title}</h2>
      <p className="lede">{item.step.summary}</p>
    </div>
  );
}
