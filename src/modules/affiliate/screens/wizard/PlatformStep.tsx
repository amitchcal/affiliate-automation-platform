import Link from "next/link";
import { ModeNotice } from "@/core/wizard/ModeNotice";
import { FACT_KEYS, FACTS, factOf, type Platform } from "@/modules/affiliate/platforms/platforms";
import { reasons, recommend } from "@/modules/affiliate/platforms/recommend";
import { choosePlatform, switchMode } from "@/modules/affiliate/wizard/actions";
import { loadWizard, openStep } from "@/modules/affiliate/wizard/load";
import { Sourced } from "../platforms/Sourced";
import { StepHeading, WizardFrame, type WizardPageProps } from "./WizardFrame";

const liveSite = (platform: Platform) =>
  platform.needs_live_site === null ? "Unknown" : platform.needs_live_site ? "Yes, before approval" : "No";

/** Step 2 (AW-05). */
export default async function PlatformStep({ params, searchParams }: WizardPageProps) {
  const { brandId } = await params;
  const { notice, error } = await searchParams;
  const { supabase, list, rows, platforms, chosen, hasAccount, answers } = await loadWizard(brandId);
  const { item } = openStep(brandId, list, rows, "platform");
  const { data: own } = await supabase.from("memberships").select("role").eq("role", "owner");

  const active = platforms.filter((platform) => platform.active || platform.id === chosen?.id);
  const compared = active.filter((platform) => platform.suggested);
  const { best, others } = recommend(active, String(answers("profile").country ?? ""));
  const automatic = item.mode === "auto";

  return (
    <WizardFrame brandId={brandId} list={list} current="platform" notice={notice} error={error}>
      <StepHeading item={item} />
      <ModeNotice brandId={brandId} item={item} switchMode={switchMode} />

      {automatic && best ? (
        <section className="panel stack tight" aria-labelledby="recommended" data-recommended={best.platform.key}>
          <h3 id="recommended">Recommended for you: {best.platform.name}</h3>
          <p>
            Scores {best.score} out of 100 for a beginner with your profile, on {best.confidence}% of the information. The
            ratings behind it are our reading of the figures below, not the platform's own.
          </p>
          <ul>{reasons(best).map((line) => <li key={line}>{line}</li>)}</ul>
          {others.map((other) => (
            <div key={other.platform.id}>
              <p><strong>Why not {other.platform.name}?</strong> {other.enough ? `It scores ${other.score}.` : `Too little is known to score it: ${other.confidence}% of the information.`}</p>
              <ul>{reasons(other).map((line) => <li key={line}>{line}</li>)}</ul>
            </div>
          ))}
        </section>
      ) : (
        <section className="panel stack tight" aria-labelledby="by-hand">
          <h3 id="by-hand">Choose by hand</h3>
          {automatic ? <p>Too little is known about these platforms to recommend one.</p> : null}
          <ol>
            <li>Rule out any platform that cannot pay you in your country. If it says Unknown, ask its support first.</li>
            <li>If you have no website yet, prefer one that does not need a live site before approval.</li>
            <li>Of those left, prefer the longer cookie period and the lower minimum payment.</li>
            <li>Open the source links below to confirm each figure, then choose.</li>
          </ol>
          <p className="hint">You should end with one name. Common mistake: choosing the highest commission before checking that you can be paid.</p>
        </section>
      )}

      <section className="stack tight" aria-labelledby="compare">
        <h3 id="compare">The platforms side by side</h3>
        <div className="scroll">
          <table className="links">
            <thead>
              <tr><th scope="col">What to compare</th>{compared.map((p) => <th scope="col" key={p.id}>{p.name}</th>)}</tr>
            </thead>
            <tbody>
              {FACT_KEYS.map((key) => (
                <tr key={key} data-fact={key}>
                  <th scope="row">{FACTS[key]}</th>
                  {compared.map((p) => {
                    const fact = factOf(p, key);
                    return <td key={p.id}><Sourced value={fact?.value} source={fact?.source_url} checked={fact?.checked_on} note={fact?.note} /></td>;
                  })}
                </tr>
              ))}
              <tr><th scope="row">Needs a live website first</th>{compared.map((p) => <td key={p.id}>{liveSite(p)}</td>)}</tr>
            </tbody>
          </table>
        </div>
      </section>

      <form action={choosePlatform} className="panel stack tight" key={`${chosen?.id}:${hasAccount}`} autoComplete="off">
        <input type="hidden" name="brand_id" value={brandId} />
        <fieldset>
          <legend>Which platform will you use?</legend>
          <div className="checks">
            {active.map((p) => (
              <label key={p.id}>
                <input type="radio" name="platform_id" value={p.id} required defaultChecked={(chosen ?? (automatic ? best?.platform : undefined))?.id === p.id} />
                {p.name}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Do you already have an account there?</legend>
          <div className="checks">
            <label><input type="radio" name="has_account" value="no" defaultChecked={!hasAccount} /> No</label>
            <label><input type="radio" name="has_account" value="yes" defaultChecked={hasAccount} /> Yes</label>
          </div>
        </fieldset>
        <div><button type="submit">Use this platform</button></div>
      </form>
      {own?.length ? <p className="hint"><Link href="/platforms">Add a platform, or update these figures</Link></p> : null}
    </WizardFrame>
  );
}
