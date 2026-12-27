import Link from "next/link";
import { MODE_LABELS, type StepProgress } from "./wizard";

const STATE_LABELS = { done: "Done", open: "To do", locked: "Locked", later: "Not built yet" } as const;

/** Every step with its state and mode (AW-01), the current one marked. */
export function StepList({ base, list, current }: { base: string; list: StepProgress[]; current?: string }) {
  const done = list.filter((item) => item.state === "done").length;
  return (
    <nav className="steps" aria-label="Launch wizard steps">
      <p className="hint">
        {done} of {list.length} steps done
      </p>
      <ol>
        {list.map(({ step, position, state, mode, waitingFor }) => {
          const label = (
            <>
              <span className="stepno">{position}</span>
              <span>
                <strong>{step.title}</strong>
                <span className="hint">
                  {STATE_LABELS[state]}
                  {state === "open" || state === "done" ? `, ${MODE_LABELS[mode].label}` : ""}
                  {state === "locked" ? `: finish ${waitingFor.join(" and ")} first` : ""}
                </span>
              </span>
            </>
          );
          return (
            <li key={step.key} data-step={step.key} data-state={state}>
              {state === "open" || state === "done" ? (
                <Link href={`${base}/${step.key}`} aria-current={step.key === current ? "step" : undefined}>
                  {label}
                </Link>
              ) : (
                <span className="stepoff">{label}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
