import Link from "next/link";
import { notFound } from "next/navigation";
import { StatusMessages } from "@/core/components/StatusMessages";
import { createClient } from "@/core/supabase/server";
import { MODE_LABELS } from "@/core/wizard/wizard";
import { CAPABILITIES, factOf, FACT_KEYS, PLATFORM_COLUMNS, RULE_KEYS, type Platform } from "@/modules/affiliate/platforms/platforms";
import { PlatformForm } from "./PlatformForm";

/** Only the owner manages platforms. The database refuses anyone else's save as well. */
async function ownerOnly() {
  const supabase = await createClient();
  const { data } = await supabase.from("memberships").select("role").eq("role", "owner");
  if (!data?.length) notFound();
  return supabase;
}

/** AW-07: every platform, with what the app can do on it. */
export async function PlatformsPage({ searchParams }: { searchParams: Promise<{ notice?: string; error?: string }> }) {
  const { notice, error } = await searchParams;
  const supabase = await ownerOnly();
  const { data, error: failure } = await supabase.from("aff_platforms").select(PLATFORM_COLUMNS).order("name");
  if (failure) throw new Error(`The platforms could not be loaded: ${failure.message}`);
  return (
    <main className="stack">
      <div>
        <p className="crumbs"><Link href="/clients">Clients</Link></p>
        <h1>Affiliate platforms</h1>
        <p className="lede">What Step 2 and Step 3 of the launch wizard know. A new platform needs no code: it starts in GUIDED mode.</p>
      </div>
      <StatusMessages notice={notice} error={error} />
      <p><Link href="/platforms/new">Add a platform</Link></p>
      <ul className="rows">
        {((data ?? []) as unknown as Platform[]).map((platform) => {
          const known = platform.aff_platform_facts.filter((f) => f.value).length;
          const rules = platform.aff_platform_rules.filter((r) => r.rule).length;
          return (
            <li key={platform.id}>
              <div className="split">
                <div>
                  <strong><Link href={`/platforms/${platform.id}`}>{platform.name}</Link></strong>
                  <div className="hint">
                    {known} of {FACT_KEYS.length} figures and {rules} of {RULE_KEYS.length} rules known.{" "}
                    {platform.aff_platform_capabilities.map((c) => `${CAPABILITIES[c.capability]}: ${MODE_LABELS[c.mode].label}`).join("; ")}
                  </div>
                </div>
                {platform.active ? null : <span className="status draft">Hidden</span>}
              </div>
            </li>
          );
        })}
      </ul>
    </main>
  );
}

function initialValues(platform: Platform): Record<string, string> {
  const values: Record<string, string | null | undefined> = {
    name: platform.name, website_url: platform.website_url, account_name_label: platform.account_name_label,
    needs_live_site: platform.needs_live_site === null ? "" : platform.needs_live_site ? "yes" : "no",
    active: platform.active ? "yes" : "no",
  };
  for (const key of FACT_KEYS) {
    const fact = factOf(platform, key);
    Object.assign(values, {
      [`fact_${key}_value`]: fact?.value, [`fact_${key}_source`]: fact?.source_url, [`fact_${key}_checked`]: fact?.checked_on,
      [`fact_${key}_rating`]: fact?.rating?.toString(), [`fact_${key}_note`]: fact?.note,
    });
  }
  for (const rule of platform.aff_platform_rules) {
    Object.assign(values, { [`rule_${rule.area}_value`]: rule.rule, [`rule_${rule.area}_source`]: rule.source_url, [`rule_${rule.area}_checked`]: rule.last_checked });
  }
  [...platform.aff_platform_guide].sort((a, b) => a.position - b.position).forEach((step, index) => Object.assign(values, {
    [`guide_${index}_instruction`]: step.instruction, [`guide_${index}_link`]: step.link, [`guide_${index}_expect`]: step.expect, [`guide_${index}_error`]: step.common_error,
  }));
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value ?? ""]));
}

/** Add a platform, or update one. */
export async function PlatformEditPage({ params }: { params?: Promise<{ platformId: string }> }) {
  const supabase = await ownerOnly();
  const id = params ? (await params).platformId : undefined;
  let platform: Platform | undefined;
  if (id) {
    const { data } = await supabase.from("aff_platforms").select(PLATFORM_COLUMNS).eq("id", id).maybeSingle();
    if (!data) notFound();
    platform = data as unknown as Platform;
  }
  return (
    <main className="stack">
      <div>
        <p className="crumbs"><Link href="/platforms">Affiliate platforms</Link></p>
        <h1>{platform ? platform.name : "Add a platform"}</h1>
        <p className="lede">Leave anything you have not confirmed blank: it shows as Unknown. Every value needs the page you found it on.</p>
      </div>
      <PlatformForm platformId={platform?.id} initial={platform ? initialValues(platform) : {}} today={new Date().toISOString().slice(0, 10)} />
    </main>
  );
}
