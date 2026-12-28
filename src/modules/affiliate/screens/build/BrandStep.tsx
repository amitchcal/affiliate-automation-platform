import { CopyText } from "@/core/components/CopyText";
import { KeepForm } from "@/core/components/KeepForm";
import { ModeNotice } from "@/core/wizard/ModeNotice";
import { addName, chooseName, pasteNames, removeName } from "@/modules/affiliate/build/actions";
import { loadBuild, namesToAvoid } from "@/modules/affiliate/build/load";
import { namePrompt, similarity } from "@/modules/affiliate/build/names";
import { switchMode } from "@/modules/affiliate/wizard/actions";
import { loadWizard, openStep } from "@/modules/affiliate/wizard/load";
import { COUNTRIES } from "@/modules/affiliate/wizard/profile";
import { Sourced } from "../platforms/Sourced";
import { StepHeading, WizardFrame, type WizardPageProps } from "../wizard/WizardFrame";

interface NameRow {
  id: string;
  name: string;
  domain: string;
  reason: string | null;
  availability: "unknown" | "free" | "taken";
  availability_source: string | null;
  checked_at: string | null;
}
const AVAILABILITY = { free: "Not registered", taken: "Registered already" };

/** Step 7 (AW-11): a name for the niche, and its domain. */
export default async function BrandStep({ params, searchParams }: WizardPageProps) {
  const { brandId } = await params;
  const { notice, error } = await searchParams;
  const { supabase, list, rows, answers } = await loadWizard(brandId);
  const { item } = openStep(brandId, list, rows, "brand");
  const { brand, offer } = await loadBuild(supabase, brandId, answers("scoring").offer_id);
  const avoid = await namesToAvoid(supabase, brandId, offer);
  const { data } = await supabase.from("aff_brand_names").select("id, name, domain, reason, availability, availability_source, checked_at").eq("brand_id", brandId).order("created_at").order("name");
  const names = ((data ?? []) as NameRow[]).map((row) => ({ ...row, ...similarity(row, avoid.blocked, avoid.others) }));
  const usable = names.filter((row) => !row.blocked.length);
  const chosen = answers("brand") as { name?: string; domain?: string };
  const brandField = <input type="hidden" name="brand_id" value={brandId} />;

  return (
    <WizardFrame brandId={brandId} list={list} current="brand" notice={notice} error={error}>
      <StepHeading item={item} />
      <ModeNotice brandId={brandId} item={item} switchMode={switchMode} />
      {chosen.name ? <p className="panel" data-chosen={chosen.domain}>Your site is <strong>{chosen.name}</strong>, at <strong>{chosen.domain}</strong>.</p> : null}

      <section className="stack tight" aria-labelledby="ideas">
        <h3 id="ideas">1. Collect names</h3>
        <p>Choose a name for the whole niche, not for one product, so the site can grow. It must not contain the name of a product, seller or platform, even misspelled.</p>
        {item.mode === "assisted" ? (
          <>
            <CopyText label="Ask your assistant for ten names" text={namePrompt(brand.niche ?? "this subject", avoid.blocked, COUNTRIES[brand.target_country ?? ""] ?? "an English-speaking country")} />
            <KeepForm action={pasteNames} key={`paste:${names.length}`}>
              {brandField}
              <label className="wide">Paste its answer <textarea name="names" className="tiny" /></label>
              <div className="wide"><button type="submit">Look these up</button></div>
            </KeepForm>
          </>
        ) : null}
        <KeepForm action={addName} key={`add:${names.length}`}>
          {brandField}
          <label>Your own idea <input type="text" name="name" maxLength={40} placeholder="For example: Plain Reel" /></label>
          <label>Its domain <input type="text" name="domain" placeholder="plainreel.com" /></label>
          <p className="hint wide">A domain you already own and do not use is fine, and costs nothing extra.</p>
          <div className="wide"><button type="submit" className="quiet">Add this name</button></div>
        </KeepForm>
      </section>

      {names.length ? (
        <section className="stack tight" aria-labelledby="names">
          <h3 id="names">Names so far ({names.length})</h3>
          <div className="scroll">
            <table className="links">
              <thead><tr><th>Name</th><th>Domain</th><th>Too close to</th><th /></tr></thead>
              <tbody>
                {names.map((row) => (
                  <tr key={row.id} data-name={row.name}>
                    <td><strong>{row.name}</strong>{row.reason ? <span className="hint block">{row.reason}</span> : null}</td>
                    <td data-availability={row.availability}>
                      {row.domain}
                      <span className="block">
                        <Sourced value={row.availability === "unknown" ? null : AVAILABILITY[row.availability]} source={row.availability_source} checked={row.checked_at?.slice(0, 10)}
                          note={row.availability === "unknown" ? "Search for it on your registrar's site." : null} />
                      </span>
                    </td>
                    <td>
                      {row.blocked.length ? <span className="tag reject">Not allowed: {row.blocked.join(", ")}</span> : null}
                      {row.similar.length ? <span className="tag organic">Check: {row.similar.join(", ")}</span> : null}
                      {!row.blocked.length && !row.similar.length ? <span className="hint">Nothing found in our list</span> : null}
                    </td>
                    <td>
                      <form action={removeName}>
                        {brandField}
                        <input type="hidden" name="name_id" value={row.id} />
                        <button type="submit" className="quiet" aria-label={`Remove ${row.name}`}>Remove</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint">Our list holds your product, its rivals, the platforms and some famous brands. It is a first look, not a trademark search.</p>
        </section>
      ) : null}

      {usable.length ? (
        <section className="stack tight" aria-labelledby="settle">
          <h3 id="settle">2. Search, buy and settle</h3>
          <ol className="guide">
            <li className="panel">
              Search the name in the trademark registers of your readers' country and your own.{" "}
              <a href="https://tmsearch.uspto.gov" target="_blank" rel="noopener noreferrer">United States register</a>,{" "}
              <a href="https://ipindia.gov.in" target="_blank" rel="noopener noreferrer">India register</a>
              <p className="hint"><strong>You should see:</strong> no registered name like yours for websites, publishing or your niche.</p>
            </li>
            <li className="panel">
              Buy the domain yourself on a registrar's own site. Pay there; Affiqube never handles the payment.
              <p className="hint"><strong>If it goes wrong:</strong> if the price is far above a normal yearly fee, someone is reselling it. Choose another name.</p>
            </li>
          </ol>
          <KeepForm action={chooseName} key={`use:${usable.map((row) => row.id).join()}:${chosen.domain}`}>
            {brandField}
            <label className="wide">
              The name to use
              <select name="name_id" defaultValue={usable.find((row) => row.domain === chosen.domain)?.id ?? ""}>
                <option value="">Choose…</option>
                {usable.map((row) => <option key={row.id} value={row.id}>{row.name} ({row.domain})</option>)}
              </select>
            </label>
            <label className="wide confirm"><input type="checkbox" name="searched" value="yes" /> I searched the trademark registers and found nothing similar for this use</label>
            <label className="wide confirm"><input type="checkbox" name="bought" value="yes" /> I own this domain</label>
            <div className="wide"><button type="submit">Use this name</button></div>
          </KeepForm>
        </section>
      ) : null}
    </WizardFrame>
  );
}
