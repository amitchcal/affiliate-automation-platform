import { MODE_LABELS } from "@/core/wizard/wizard";
import { ACCOUNT_STATUSES, REJECTION_REASONS, rejectionAdvice, type AccountStatus, type RejectionReason } from "@/modules/affiliate/platforms/account";
import { RULE_AREAS, RULE_KEYS } from "@/modules/affiliate/platforms/platforms";
import { ModeNotice } from "@/core/wizard/ModeNotice";
import { saveAccount, switchMode, testConnection } from "@/modules/affiliate/wizard/actions";
import { loadWizard, openStep } from "@/modules/affiliate/wizard/load";
import { Sourced } from "../platforms/Sourced";
import { StepHeading, WizardFrame, type WizardPageProps } from "./WizardFrame";

/** Step 3 (AW-06), with the automatic sales-report connection where the platform has one (AW-03). */
export default async function AccountStep({ params, searchParams }: WizardPageProps) {
  const { brandId } = await params;
  const { notice, error } = await searchParams;
  const { supabase, list, rows, chosen, hasAccount } = await loadWizard(brandId);
  const { item, row } = openStep(brandId, list, rows, "account");
  if (!chosen) return null; // Unreachable: the step is locked until a platform is chosen.

  const { data: account } = await supabase
    .from("aff_platform_accounts")
    .select("status, public_name, rejection_reason")
    .eq("brand_id", brandId)
    .eq("platform_id", chosen.id)
    .maybeSingle();
  const status = (account?.status ?? "not_started") as AccountStatus;
  const reason = (account?.rejection_reason ?? null) as RejectionReason | null;
  const reports = chosen.aff_platform_capabilities.find((capability) => capability.capability === "fetch_reports");
  const failed = row?.answers.connection === "failed";
  const guide = [...chosen.aff_platform_guide].sort((a, b) => a.position - b.position);

  const guideList = (
    <ol className="guide">
      {guide.map((g) => (
        <li key={g.position} className="panel">
          <p>{g.instruction}</p>
          {g.link ? <p><a href={g.link} target="_blank" rel="noopener noreferrer">Open {new URL(g.link).hostname}</a></p> : null}
          {g.expect ? <p className="hint"><strong>You should see:</strong> {g.expect}</p> : null}
          {g.common_error ? <p className="hint"><strong>If it goes wrong:</strong> {g.common_error}</p> : null}
        </li>
      ))}
    </ol>
  );

  return (
    <WizardFrame brandId={brandId} list={list} current="account" notice={notice} error={error}>
      <StepHeading item={item} />
      <ModeNotice brandId={brandId} item={item} switchMode={switchMode} />
      <p className="panel">
        <strong>Keep private details private.</strong> Enter passwords, tax, bank and identity details only on {chosen.name}'s own
        site. Affiqube never asks for them and has nowhere to store them.
      </p>

      {status === "rejected" ? (
        <section className="error stack tight" aria-labelledby="advice">
          <h3 id="advice">What to do about the rejection</h3>
          <ul>{rejectionAdvice(reason).map((line) => <li key={line}>{line}</li>)}</ul>
        </section>
      ) : null}

      {/* Someone who has an account already records it first; the guide stays within reach. */}
      {hasAccount || status === "approved" ? null : (
        <section className="stack tight" aria-labelledby="guide">
          <h3 id="guide">How to open a {chosen.name} account</h3>
          {guideList}
        </section>
      )}

      <form action={saveAccount} className="panel grid" key={`${status}:${account?.public_name}:${reason}`} autoComplete="off">
        <input type="hidden" name="brand_id" value={brandId} />
        <label>
          Status of your account
          <select name="status" defaultValue={status}>
            {Object.entries(ACCOUNT_STATUSES).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
          </select>
        </label>
        <label>
          {chosen.account_name_label} <span className="hint">The public name in your links. Never a password or key.</span>
          <input type="text" name="public_name" maxLength={40} defaultValue={account?.public_name ?? ""} />
        </label>
        <label className="wide">
          If rejected, why? <span className="hint">Used only when the status is Rejected.</span>
          <select name="rejection_reason" defaultValue={reason ?? "other"}>
            {Object.entries(REJECTION_REASONS).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
          </select>
        </label>
        <div className="wide"><button type="submit">Save status</button></div>
      </form>

      {hasAccount && status !== "approved" ? (
        <details>
          <summary>How to open a {chosen.name} account</summary>
          {guideList}
        </details>
      ) : null}

      {reports?.mode === "auto" && status === "approved" ? (
        <section className="panel stack tight" aria-labelledby="reports">
          <h3 id="reports">Sales reports</h3>
          <p>
            <span className={`status ${failed ? "changed" : "published"}`} data-connection={failed ? "guided" : "auto"}>
              {MODE_LABELS[failed ? "guided" : "auto"].label}
            </span>{" "}
            {failed ? "The automatic connection is not working yet. You can carry on with the next step without it." : reports.note}
          </p>
          {failed ? (
            <>
              <p className="hint">{row?.last_error}</p>
              <ol>
                <li>
                  In your main ClickBank account, create an API key that may read orders.{" "}
                  <a href="https://support.clickbank.com/en/articles/10535395" target="_blank" rel="noopener noreferrer">ClickBank's instructions</a>
                </li>
                <li>Put the key in your hosting provider's settings as CLICKBANK_API_KEY. Do not paste it here, in an email or in a chat.</li>
                <li>Restart the application, then press the button again. You should see "Connected".</li>
              </ol>
            </>
          ) : null}
          <form action={testConnection}>
            <input type="hidden" name="brand_id" value={brandId} />
            <button type="submit" className="quiet">{row?.answers.connection ? "Check the connection again" : "Check the connection"}</button>
          </form>
        </section>
      ) : null}

      <section className="stack tight" aria-labelledby="rules">
        <h3 id="rules">{chosen.name}'s rules</h3>
        <table className="links">
          <tbody>
            {RULE_KEYS.map((area) => {
              const rule = chosen.aff_platform_rules.find((candidate) => candidate.area === area);
              return (
                <tr key={area}>
                  <th scope="row">{RULE_AREAS[area]}</th>
                  <td><Sourced value={rule?.rule} source={rule?.source_url} checked={rule?.last_checked} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </WizardFrame>
  );
}
