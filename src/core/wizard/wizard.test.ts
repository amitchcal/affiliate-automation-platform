import { describe, expect, it } from "vitest";
import { fallbackMode, moveAfter, progress, resumeAt, type StepRow, type WizardStep } from "./wizard";

const step = (key: string, requires: string[] = [], extra: Partial<WizardStep> = {}): WizardStep => ({
  key, title: key.toUpperCase(), summary: "", modes: ["auto", "guided"], requires, ...extra,
});
const row = (step_key: string, status: StepRow["status"], mode: StepRow["mode"] = "auto"): StepRow => ({
  step_key, status, mode, answers: {}, last_error: null, updated_at: "",
});
const STEPS = [step("a"), step("b", ["a"]), step("c", ["b"]), step("d", ["c"], { comingLater: true })];

describe("wizard engine", () => {
  it("AW-01: opens only the first step at the start, and says what the others wait for", () => {
    const list = progress(STEPS, []);
    expect(list.map((i) => i.state)).toEqual(["open", "locked", "locked", "later"]);
    expect(list[1].waitingFor).toEqual(["A"]);
    expect(resumeAt(list)?.step.key).toBe("a");
  });

  it("AW-02: resumes at the first unfinished step, and at none when all built steps are done", () => {
    expect(resumeAt(progress(STEPS, [row("a", "done"), row("b", "in_progress")]))?.step.key).toBe("b");
    expect(resumeAt(progress(STEPS, [row("a", "done"), row("b", "done"), row("c", "done")]))).toBeUndefined();
  });

  it("locks a finished step again when the step before it is reopened", () => {
    const list = progress(STEPS, [row("a", "in_progress"), row("b", "done")]);
    expect(list.map((i) => i.state).slice(0, 2)).toEqual(["open", "locked"]);
  });

  it("AW-03: falls back one mode at a time, and has nowhere to fall from the last", () => {
    expect(fallbackMode(STEPS[0], "auto")).toBe("guided");
    expect(fallbackMode(STEPS[0], "guided")).toBeUndefined();
  });

  it("keeps the saved mode, unless the step no longer offers it", () => {
    expect(progress(STEPS, [row("a", "in_progress", "guided")])[0].mode).toBe("guided");
    expect(progress(STEPS, [row("a", "in_progress", "assisted")])[0].mode).toBe("auto");
  });

  it("moves a step after another, renumbers, and makes it wait", () => {
    const moved = progress(moveAfter(STEPS, "b", "c"), [row("a", "done")]);
    expect(moved.map((i) => [i.step.key, i.position])).toEqual([["a", 1], ["c", 2], ["b", 3], ["d", 4]]);
    expect(moved[2].waitingFor).toEqual(["C"]);
    expect(moveAfter(STEPS, "missing", "c")).toBe(STEPS);
  });
});
