import { fallbackMode, MODE_LABELS, type StepProgress } from "./wizard";

/** The mode a step is running in, and the way out when it does not work (AW-03). */
export function ModeNotice({
  brandId,
  item,
  switchMode,
}: {
  brandId: string;
  item: StepProgress;
  switchMode: (formData: FormData) => Promise<void>;
}) {
  const lower = fallbackMode(item.step, item.mode);
  const highest = item.step.modes[0];
  const target = lower ?? (item.mode !== highest ? highest : undefined);
  return (
    <div className="split modebar">
      <p>
        <span className="status published" data-mode={item.mode}>{MODE_LABELS[item.mode].label}</span>{" "}
        {MODE_LABELS[item.mode].meaning}
      </p>
      {target ? (
        <form action={switchMode}>
          <input type="hidden" name="brand_id" value={brandId} />
          <input type="hidden" name="step" value={item.step.key} />
          <input type="hidden" name="mode" value={target} />
          <button type="submit" className="quiet">
            {lower ? "Not working? Do this step by hand" : `Try ${MODE_LABELS[highest].label} again`}
          </button>
        </form>
      ) : null}
    </div>
  );
}
