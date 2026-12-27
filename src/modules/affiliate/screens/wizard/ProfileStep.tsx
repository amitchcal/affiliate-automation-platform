import { AutoSaveForm } from "@/core/wizard/AutoSaveForm";
import { ModeNotice } from "@/core/wizard/ModeNotice";
import { finishProfile, saveProfileDraft, switchMode } from "@/modules/affiliate/wizard/actions";
import { loadWizard, openStep } from "@/modules/affiliate/wizard/load";
import { COUNTRIES, CURRENCIES, LANGUAGES, type ProfileAnswers } from "@/modules/affiliate/wizard/profile";
import { StepHeading, WizardFrame, type WizardPageProps } from "./WizardFrame";

function Choice({ name, label, hint, options, value }: { name: string; label: string; hint?: string; options: Record<string, string>; value?: string }) {
  return (
    <label>
      {label} {hint ? <span className="hint">{hint}</span> : null}
      <select name={name} defaultValue={value ?? ""}>
        <option value="">Choose…</option>
        {Object.entries(options).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
    </label>
  );
}

/** Step 1 (AW-04). */
export default async function ProfileStep({ params, searchParams }: WizardPageProps) {
  const { brandId } = await params;
  const { notice, error } = await searchParams;
  const { list, rows, answers: all } = await loadWizard(brandId);
  const { item } = openStep(brandId, list, rows, "profile");
  const answers = all("profile") as ProfileAnswers;

  return (
    <WizardFrame brandId={brandId} list={list} current="profile" notice={notice} error={error}>
      <StepHeading item={item} />
      <ModeNotice brandId={brandId} item={item} switchMode={switchMode} />
      <AutoSaveForm action={finishProfile} saveDraft={saveProfileDraft}>
        <input type="hidden" name="brand_id" value={brandId} />
        <Choice name="country" label="Your country" hint="Where you are paid." options={COUNTRIES} value={answers.country} />
        <Choice name="market" label="Your readers' country" hint="Whose searches you want to answer." options={COUNTRIES} value={answers.market} />
        <Choice name="language" label="Language of the site" options={LANGUAGES} value={answers.language} />
        <label>
          Hours you have each week
          <input type="number" name="hours" min={1} max={80} step={1} defaultValue={answers.hours ?? ""} />
        </label>
        <label>
          Monthly budget <span className="hint">For a domain and tools. 0 is fine.</span>
          <input type="number" name="budget" min={0} step={1} defaultValue={answers.budget ?? ""} />
        </label>
        <Choice name="currency" label="Currency" options={Object.fromEntries(CURRENCIES.map((c) => [c, c]))} value={answers.currency ?? "INR"} />
        <label className="wide">
          Your interests <span className="hint">Subjects you know or enjoy, separated by commas. They guide the niche ideas in Step 4.</span>
          <input type="text" name="interests" maxLength={500} defaultValue={answers.interests ?? ""} placeholder="For example: productivity software, dog training" />
        </label>
        <div className="wide">
          <button type="submit">Save and continue</button>
        </div>
      </AutoSaveForm>
    </WizardFrame>
  );
}
