"use client";

import { useActionState } from "react";
import { GUIDE_ROWS } from "@/modules/affiliate/platforms/platform-form";
import { FACT_KEYS, FACTS, RULE_AREAS, RULE_KEYS } from "@/modules/affiliate/platforms/platforms";
import { savePlatform } from "./actions";

/** The Add platform form (AW-07). Only the name and one guide step are required; a blank value means Unknown. */
export function PlatformForm({ platformId, initial, today }: { platformId?: string; initial: Record<string, string>; today: string }) {
  const [state, action, saving] = useActionState(savePlatform, { problems: [], values: null, attempt: 0 });
  const values = state.values ?? initial;
  const text = (name: string, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label>
      {label}
      <input type="text" name={name} defaultValue={values[name] ?? ""} {...extra} />
    </label>
  );
  const sourced = (prefix: string) => (
    <>
      {text(`${prefix}_value`, "What you found", { maxLength: prefix.startsWith("rule") ? 500 : 300, placeholder: "Blank = Unknown" })}
      {text(`${prefix}_source`, "Page where you found it", { type: "url", placeholder: "https://" })}
      {text(`${prefix}_checked`, "Date checked", { type: "date", max: today })}
    </>
  );

  return (
    <form action={action} key={state.attempt} className="stack" autoComplete="off">
      {state.problems.length ? (
        <div className="error" role="alert">
          <p>Not saved yet:</p>
          <ul>{state.problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
        </div>
      ) : null}
      {platformId ? <input type="hidden" name="platform_id" value={platformId} /> : null}

      <fieldset className="panel grid">
        <legend>The platform</legend>
        {text("name", "Name", { required: true, maxLength: 80 })}
        {text("website_url", "Website", { type: "url", placeholder: "https://" })}
        {text("account_name_label", "What it calls your public account name", { maxLength: 60, placeholder: "For example: Publisher ID" })}
        <label>
          Needs a live website before approval?
          <select name="needs_live_site" defaultValue={values.needs_live_site ?? ""}>
            <option value="">Unknown</option><option value="no">No</option><option value="yes">Yes</option>
          </select>
        </label>
        {platformId ? (
          <label>
            Offer it in Step 2?
            <select name="active" defaultValue={values.active ?? "yes"}><option value="yes">Yes</option><option value="no">No, keep it hidden</option></select>
          </label>
        ) : null}
      </fieldset>

      <section className="stack tight">
        <h2>Account guide</h2>
        <p className="lede">Numbered steps for opening an account. Write at least one.</p>
        {Array.from({ length: GUIDE_ROWS }, (_, index) => (
          <fieldset key={index} className="panel grid">
            <legend>Step {index + 1}</legend>
            {text(`guide_${index}_instruction`, "What to do", { required: index === 0, maxLength: 500 })}
            {text(`guide_${index}_link`, "Link", { type: "url", placeholder: "https://" })}
            {text(`guide_${index}_expect`, "What you should see", { maxLength: 300 })}
            {text(`guide_${index}_error`, "Common error", { maxLength: 400 })}
          </fieldset>
        ))}
      </section>

      <section className="stack tight">
        <h2>Figures for the comparison</h2>
        {FACT_KEYS.map((key) => (
          <fieldset key={key} className="panel grid">
            <legend>{FACTS[key]}</legend>
            {sourced(`fact_${key}`)}
            <label>
              For a beginner this is
              <select name={`fact_${key}_rating`} defaultValue={values[`fact_${key}_rating`] ?? ""}>
                <option value="">Not rated</option><option value="2">Good</option><option value="1">Fair</option><option value="0">Hard</option>
              </select>
            </label>
            <label className="wide">
              Note
              <input type="text" name={`fact_${key}_note`} maxLength={400} defaultValue={values[`fact_${key}_note`] ?? ""} />
            </label>
          </fieldset>
        ))}
      </section>

      <section className="stack tight">
        <h2>Rules</h2>
        {RULE_KEYS.map((key) => (
          <fieldset key={key} className="panel grid"><legend>{RULE_AREAS[key]}</legend>{sourced(`rule_${key}`)}</fieldset>
        ))}
      </section>
      <div><button type="submit" disabled={saving}>{saving ? "Saving…" : "Save platform"}</button></div>
    </form>
  );
}
