import Link from "next/link";
import { ConfirmButton } from "@/core/components/ConfirmButton";
import { KeepForm } from "@/core/components/KeepForm";
import { checkDomainNow } from "@/core/domains/actions";
import { CHECK_MESSAGES, dnsTargets, type CheckReason } from "@/core/domains/dns-check";
import { ModeNotice } from "@/core/wizard/ModeNotice";
import { connectDomain, finishPublish, goLiveNow, publishPages } from "@/modules/affiliate/build/actions";
import { isPublishedAsIs, loadBuild } from "@/modules/affiliate/build/load";
import { PAGE_TYPE_KEYS } from "@/modules/affiliate/build/page-types";
import { CHECKLIST_LABELS, checklistReason, type ChecklistItem } from "@/modules/affiliate/site/launch";
import { switchMode } from "@/modules/affiliate/wizard/actions";
import { loadWizard, openStep, wizardPath } from "@/modules/affiliate/wizard/load";
import { StepHeading, WizardFrame, type WizardPageProps } from "../wizard/WizardFrame";

/** Step 10 (AW-14): approve, connect the domain, go live, tell Google. */
export default async function PublishStep({ params, searchParams }: WizardPageProps) {
  const { brandId } = await params;
  const { notice, error } = await searchParams;
  const { supabase, list, rows, answers } = await loadWizard(brandId);
  const { item } = openStep(brandId, list, rows, "publish");
  const { brand, pages, site } = await loadBuild(supabase, brandId, answers("scoring").offer_id);
  const [{ data: host }, { data: checklist }] = await Promise.all([
    supabase.from("brand_domains").select("id, host, status, verification_code, check_ok, check_reason, failed_since").eq("brand_id", brandId).eq("host", brand.domain ?? "").eq("purpose", "site").maybeSingle(),
    supabase.rpc("site_launch_checklist", { p_brand: brandId }),
  ]);
  const items = ((checklist ?? []) as ChecklistItem[]).filter((entry) => entry.key !== "module" && entry.key !== "privacy_current");
  const ready = items.length > 0 && items.every((entry) => entry.passed);
  const live = site?.status === "live";
  const published = pages.length > 0 && pages.every(isPublishedAsIs);
  const order = (page: (typeof pages)[number]) => (page.page_type ? PAGE_TYPE_KEYS.indexOf(page.page_type) : 10);
  const targets = dnsTargets();
  const root = brand.domain?.split(".").length === 2;
  const brandField = <input type="hidden" name="brand_id" value={brandId} />;

  return (
    <WizardFrame brandId={brandId} list={list} current="publish" notice={notice} error={error}>
      <StepHeading item={item} />
      <ModeNotice brandId={brandId} item={item} switchMode={switchMode} />
      <p className="panel" data-live={live ? "yes" : "no"}>{live ? <>Your site is live at <a href={`https://${brand.domain}`} target="_blank" rel="noopener">{brand.domain}</a>.</> : "Nothing is public yet. The site opens to visitors only when you press Go live in part 3."}</p>

      <section className="stack tight" aria-labelledby="read">
        <h3 id="read">1. Read and approve every page</h3>
        <KeepForm action={publishPages} className="panel stack tight" key={`read:${pages.map((page) => `${page.id}${isPublishedAsIs(page)}`).join()}`}>
          {brandField}
          {[...pages].sort((a, b) => order(a) - order(b)).map((page) => (
            <label key={page.id} className="confirm">
              <input type="checkbox" name="read" value={page.id} defaultChecked={isPublishedAsIs(page)} />
              <span>I have read <Link href={page.page_type ? `${wizardPath(brandId)}/site/${page.id}#preview` : `/brands/${brandId}/pages/${page.id}#preview`} target="_blank">{page.title}</Link>{page.status === "published" && !isPublishedAsIs(page) ? <strong> (changed since you approved it)</strong> : null}</span>
            </label>
          ))}
          <div><button type="submit">{published ? "Approve again" : "Approve these pages"}</button></div>
        </KeepForm>
        {pages.some((page) => page.status === "published") ? <p><a href={`/site/${brand.domain}`} target="_blank" rel="noopener">See the whole site as visitors will</a> (only you and your team can open this)</p> : null}
      </section>

      <section className="stack tight" aria-labelledby="domain">
        <h3 id="domain">2. Connect {brand.domain}</h3>
        {!host ? (
          <form action={connectDomain} className="panel stack tight">
            {brandField}
            <p>This adds the domain to your site and shows the two records to enter at your registrar.</p>
            <div><button type="submit">Connect {brand.domain}</button></div>
          </form>
        ) : (
          <div className="panel stack tight" data-domain={host.status}>
            {host.status === "verified" && !host.failed_since ? <p><span className="status published">Connected</span> {host.host} points at your site.</p> : (
              <>
                <ol>
                  <li>Sign in at the registrar where you bought the domain, and open its DNS settings.</li>
                  <li>Add a TXT record. Name: <span className="mono">_affiqube</span> Value: <span className="mono">{host.verification_code}</span></li>
                  <li>
                    {root && targets.addresses[0] ? <>Add an A record. Name: <span className="mono">@</span> Value: <span className="mono">{targets.addresses[0]}</span>. Remove any other A record named @.</>
                      : targets.cnames[0] ? <>Add a CNAME record. Name: <span className="mono">{root ? "@" : brand.domain?.split(".")[0]}</span> Value: <span className="mono">{targets.cnames[0]}</span></>
                        : <>The address to point at is not set on the server yet (SITE_DNS_A_TARGETS). It comes from the hosting provider.</>}
                  </li>
                  <li>Add the domain in your hosting provider's settings too, so it gets its security certificate.</li>
                </ol>
                <p className="hint"><strong>If it goes wrong:</strong> records can take a few hours to spread. {host.check_ok === false && host.check_reason ? CHECK_MESSAGES[host.check_reason as CheckReason](host.host) : ""}</p>
              </>
            )}
            <form action={checkDomainNow}>
              <input type="hidden" name="return_to" value={`${wizardPath(brandId)}/publish`} />
              <input type="hidden" name="domain_id" value={host.id} />
              <button type="submit" className="quiet">Check domain</button>
            </form>
          </div>
        )}
      </section>

      <section className="stack tight" aria-labelledby="live">
        <h3 id="live">3. Go live</h3>
        <ul className="rows" aria-label="Launch checklist">
          {items.map((entry) => (
            <li key={entry.key} data-check={entry.key} data-passed={entry.passed ? "yes" : "no"} className="split">
              <span>{CHECKLIST_LABELS[entry.key] ?? entry.key}</span>
              {entry.passed ? <span className="status published">Ready</span> : <span className="hint">{checklistReason(entry)}</span>}
            </li>
          ))}
        </ul>
        {live ? null : ready ? (
          <form action={goLiveNow}>{brandField}<ConfirmButton message={`Open ${brand.domain} to the public now? You can take it offline again on the Site and links tab.`}>Go live</ConfirmButton></form>
        ) : <p className="hint">The button appears when every line is ready.</p>}
      </section>

      {live ? (
        <section className="stack tight" aria-labelledby="google">
          <h3 id="google">4. Tell Google</h3>
          <ol className="guide">
            <li className="panel">Open your sitemap: <a href={`https://${brand.domain}/sitemap.xml`} target="_blank" rel="noopener">https://{brand.domain}/sitemap.xml</a><p className="hint"><strong>You should see:</strong> a list of {pages.length + 1} addresses.</p></li>
            <li className="panel">
              Sign in to <a href="https://search.google.com/search-console" target="_blank" rel="noopener noreferrer">Google Search Console</a> (free), add a property of type Domain and enter {brand.domain}. Google gives you a TXT record; add it at your registrar and press Verify.
              <p className="hint"><a href="https://support.google.com/webmasters/answer/9008080" target="_blank" rel="noopener noreferrer">Google's instructions</a></p>
            </li>
            <li className="panel">In Search Console, open Sitemaps, enter <span className="mono">https://{brand.domain}/sitemap.xml</span> and press Submit.<p className="hint"><strong>You should see:</strong> the status Success. It can take a day.</p></li>
          </ol>
          <KeepForm action={finishPublish} className="panel stack tight">
            {brandField}
            <label className="confirm"><input type="checkbox" name="opened" value="yes" /> The sitemap opens</label>
            <label className="confirm"><input type="checkbox" name="submitted" value="yes" /> I submitted it in Search Console</label>
            <div><button type="submit">Finish this step</button></div>
          </KeepForm>
        </section>
      ) : null}
    </WizardFrame>
  );
}
