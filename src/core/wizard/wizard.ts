/**
 * The launch wizard's engine (AW-01 to AW-03; W-02, W-03). Pure logic: which
 * steps there are, in what order, which can be opened, and where to resume.
 * Modules describe their own steps; core knows none of them by name.
 */

/** From most to least automatic. Every step runs in the highest mode it can. */
export const STEP_MODES = ["auto", "assisted", "guided"] as const;
export type StepMode = (typeof STEP_MODES)[number];

export const MODE_LABELS: Record<StepMode, { label: string; meaning: string }> = {
  auto: { label: "AUTO", meaning: "The app does this for you." },
  assisted: { label: "ASSISTED", meaning: "The app prepares everything; you paste or upload it." },
  guided: { label: "GUIDED", meaning: "You do this by hand, with step-by-step instructions." },
};

export interface WizardStep {
  key: string;
  title: string;
  /** One sentence on what this step settles. */
  summary: string;
  /** The modes this step can run in, highest first. */
  modes: StepMode[];
  /** Keys of the steps that must be done first. */
  requires: string[];
  /** Set for a step that is not built yet: it is listed, and cannot be opened. */
  comingLater?: boolean;
}

/** A saved step, as stored in wizard_steps. No row means "not started". */
export interface StepRow {
  step_key: string;
  status: "in_progress" | "done";
  mode: StepMode;
  answers: Record<string, unknown>;
  last_error: string | null;
  updated_at: string;
}

export type StepState = "done" | "open" | "locked" | "later";

export interface StepProgress {
  step: WizardStep;
  /** 1, 2, 3... in the order this brand follows. */
  position: number;
  state: StepState;
  mode: StepMode;
  /** Titles of the unfinished steps that keep this one locked. */
  waitingFor: string[];
}

/** Moves one step to just after another, and makes it wait for that step. */
export function moveAfter(steps: WizardStep[], key: string, after: string): WizardStep[] {
  const moving = steps.find((step) => step.key === key);
  if (!moving || !steps.some((step) => step.key === after)) return steps;
  return steps
    .filter((step) => step.key !== key)
    .flatMap((step) =>
      step.key === after ? [step, { ...moving, requires: [...new Set([...moving.requires, after])] }] : [step],
    );
}

export function progress(steps: WizardStep[], rows: StepRow[]): StepProgress[] {
  const saved = new Map(rows.map((row) => [row.step_key, row]));
  const done = (key: string) => saved.get(key)?.status === "done";
  return steps.map((step, index) => {
    const waitingFor = step.requires.filter((key) => !done(key)).map((key) => steps.find((s) => s.key === key)?.title ?? key);
    const row = saved.get(step.key);
    const state: StepState = step.comingLater ? "later" : waitingFor.length > 0 ? "locked" : done(step.key) ? "done" : "open";
    // A saved mode counts only while the step still offers it.
    const mode = row && step.modes.includes(row.mode) ? row.mode : step.modes[0];
    return { step, position: index + 1, state, mode, waitingFor };
  });
}

/** Where to resume: the first unfinished step that can be opened, if any. */
export function resumeAt(list: StepProgress[]): StepProgress | undefined {
  return list.find((item) => item.state === "open");
}

/** The next mode down, for when this one fails. Undefined when there is none. */
export function fallbackMode(step: WizardStep, current: StepMode): StepMode | undefined {
  return step.modes[step.modes.indexOf(current) + 1];
}
