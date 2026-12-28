import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadComparison } from "@/modules/affiliate/research/load";
import type { BusinessDetails } from "@/modules/affiliate/site/site";
import type { BuildContext, PageType } from "./page-types";

export interface PageRow {
  id: string;
  kind: "standard" | "offer" | "article";
  page_type: PageType | null;
  template_key: string | null;
  slug: string;
  title: string;
  summary: string;
  draft_body: string;
  meta_title: string;
  meta_description: string;
  status: "draft" | "published";
  offer_id: string | null;
  updated_at: string;
  published_title: string | null;
  published_summary: string | null;
  published_body: string | null;
  published_meta_title: string | null;
  published_meta_description: string | null;
}
/** Whether visitors would see exactly this draft (AW-14). */
export const isPublishedAsIs = (page: PageRow) =>
  page.status === "published" && page.title === page.published_title && page.summary === page.published_summary && page.draft_body === page.published_body &&
  page.meta_title === page.published_meta_title && page.meta_description === page.published_meta_description;
export const PAGE_COLUMNS = "id, kind, page_type, template_key, slug, title, summary, draft_body, meta_title, meta_description, status, offer_id, updated_at, published_title, published_summary, published_body, published_meta_title, published_meta_description";

export interface ApprovedOffer {
  id: string;
  name: string;
  seller_ref: string | null;
  affiliate_link: string | null;
}

/** The brand, its approved product and its pages, as Steps 7 to 10 need them. */
export async function loadBuild(supabase: SupabaseClient, brandId: string, offerId: unknown) {
  const [{ data: brand }, { data: offer }, { data: pages, error }, { data: site }] = await Promise.all([
    supabase.from("brands").select("id, client_id, name, domain, niche, profile, target_country").eq("id", brandId).single(),
    supabase.from("offers").select("id, name, seller_ref, affiliate_link, status").eq("brand_id", brandId).eq("status", "approved")
      .eq("id", typeof offerId === "string" ? offerId : "00000000-0000-0000-0000-000000000000").maybeSingle(),
    supabase.from("site_pages").select(PAGE_COLUMNS).eq("brand_id", brandId).order("created_at"),
    supabase.from("aff_sites").select("status, theme").eq("brand_id", brandId).maybeSingle(),
  ]);
  if (error) throw new Error(`The site's pages could not be loaded: ${error.message}`);
  return {
    brand: brand as { id: string; client_id: string; name: string; domain: string | null; niche: string | null; profile: BusinessDetails; target_country: string | null },
    offer: offer as ApprovedOffer | null,
    pages: (pages ?? []) as unknown as PageRow[],
    site: site as { status: "draft" | "live" | "offline"; theme: string | null } | null,
  };
}
export type Build = Awaited<ReturnType<typeof loadBuild>>;

export async function buildContext(supabase: SupabaseClient, { brand, offer }: Build): Promise<BuildContext | null> {
  if (!offer) return null;
  const [products, { data: rules }] = await Promise.all([
    loadComparison(supabase, offer.id),
    supabase.from("offer_rules").select("rules").eq("offer_id", offer.id).maybeSingle(),
  ]);
  return {
    brand: brand.name, operator: brand.profile?.operator ?? "", email: brand.profile?.email ?? "", niche: brand.niche ?? "this subject", product: offer.name, products,
    sellerRules: ((rules?.rules ?? []) as { rule?: string }[]).map((item) => item.rule ?? "").filter(Boolean),
  };
}

/** Names the brand must keep away from: its product, seller and rivals, and the platforms; and the other products it looked at. */
export async function namesToAvoid(supabase: SupabaseClient, brandId: string, offer: ApprovedOffer | null) {
  const [{ data: rivals }, { data: others }, { data: platforms }] = await Promise.all([
    supabase.from("aff_comparison_products").select("name").eq("brand_id", brandId).gt("position", 0),
    supabase.from("offers").select("name").eq("brand_id", brandId).neq("status", "approved"),
    supabase.from("aff_platforms").select("name").neq("key", "other_network"),
  ]);
  const list = (rows: { name: string }[] | null) => (rows ?? []).map((row) => row.name);
  return { blocked: [offer?.name, offer?.seller_ref, ...list(rivals), ...list(platforms), "Amazon"].filter((name): name is string => Boolean(name)), others: list(others) };
}
