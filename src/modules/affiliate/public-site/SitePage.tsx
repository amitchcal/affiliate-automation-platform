import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { scriptJson, structuredData } from "@/modules/affiliate/build/seo";
import { getBrand, getPage, getSite, isPreview, siteBase } from "@/modules/affiliate/site/public-site";
import { PageArticle } from "./PageArticle";

type Params = Promise<{ host: string; slug: string }>;

/** Titles, descriptions and the one address to index (AW-12). A preview is never indexed. */
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { host: rawHost, slug } = await params;
  const host = decodeURIComponent(rawHost);
  const [page, site, preview] = await Promise.all([getPage(host, slug), getSite(host), isPreview()]);
  if (!page) return {};
  const title = page.meta_title || page.title;
  const description = page.meta_description || page.summary || undefined;
  return {
    title, description,
    ...(preview ? { robots: { index: false, follow: false } } : { alternates: { canonical: `https://${site.main_host ?? host}/${slug}` }, openGraph: { title, description, type: "article" as const } }),
  };
}

export default async function SitePage({ params }: { params: Params }) {
  const { host: rawHost, slug } = await params;
  const host = decodeURIComponent(rawHost);
  const [brand, page, base, site] = await Promise.all([getBrand(host), getPage(host, slug), siteBase(host), getSite(host)]);
  if (!brand || !page) notFound();
  const data = structuredData({
    host: site.main_host ?? host, brand: brand.name,
    page: { slug: page.slug, title: page.title, description: page.meta_description || page.summary || "", type: page.page_type ?? page.kind, published_at: page.published_at, body: page.body },
  });
  return (
    <>
      <PageArticle page={page} brand={brand.name} base={base} ctaHref={page.cta_link ? `${base}/go/${page.cta_link}?from=${encodeURIComponent(page.slug)}` : undefined} />
      {page.kind !== "standard" ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: scriptJson(data) }} /> : null}
    </>
  );
}
