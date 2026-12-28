import type { Metadata } from "next";
import Link from "next/link";
import { scriptJson, structuredData } from "@/modules/affiliate/build/seo";
import { getBrand, getPages, getSite, isPreview, siteBase, type PublicPageSummary } from "@/modules/affiliate/site/public-site";

export async function generateMetadata({ params }: { params: Promise<{ host: string }> }): Promise<Metadata> {
  const host = decodeURIComponent((await params).host);
  const [brand, site, preview] = await Promise.all([getBrand(host), getSite(host), isPreview()]);
  if (!brand) return {};
  return {
    title: brand.tagline ? `${brand.name}: ${brand.tagline}` : brand.name,
    description: brand.tagline ?? undefined,
    ...(preview ? { robots: { index: false, follow: false } } : { alternates: { canonical: `https://${site.main_host ?? host}/` } }),
  };
}

/** S-05: the home page lists the brand's published offer pages and articles. */
export default async function SiteHome({ params }: { params: Promise<{ host: string }> }) {
  const host = decodeURIComponent((await params).host);
  const [brand, pages, base, site] = await Promise.all([getBrand(host), getPages(host), siteBase(host), getSite(host)]);
  if (!brand) return null;

  const review = pages.find((page) => page.page_type === "review");
  if (review && site.theme) {
    return (
      <>
        <Contents brand={brand.name} tagline={brand.tagline} review={review} pages={pages} base={base} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: scriptJson(structuredData({ host: site.main_host ?? host, brand: brand.name, description: brand.tagline })) }} />
      </>
    );
  }

  const offers = pages.filter((page) => page.kind === "offer");
  const articles = pages.filter((page) => page.kind === "article");
  const hasDisclosure = pages.some((page) => page.slug === "affiliate-disclosure");

  return (
    <>
      <h1>{brand.tagline || brand.name}</h1>
      <p className="disclosure">
        {brand.name} earns a commission on purchases made through links on this site, at no extra cost to you.{" "}
        {hasDisclosure ? <Link href={`${base}/affiliate-disclosure`}>Read our disclosure</Link> : null}
      </p>

      {offers.length > 0 ? (
        <>
          <h2>Product overviews</h2>
          <ul className="listing">
            {offers.map((page) => (
              <li key={page.slug}>
                <h3>
                  <Link href={`${base}/${page.slug}`}>{page.title}</Link>
                </h3>
                {page.summary ? <p>{page.summary}</p> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {articles.length > 0 ? (
        <>
          <h2>Guides</h2>
          <ul className="listing">
            {articles.map((page) => (
              <li key={page.slug}>
                <h3>
                  <Link href={`${base}/${page.slug}`}>{page.title}</Link>
                </h3>
                {page.summary ? <p>{page.summary}</p> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {offers.length === 0 && articles.length === 0 ? <p>This site is being prepared. Please check back soon.</p> : null}
    </>
  );
}

const ORDER = ["comparison", "best_for", "buying_guide", "faq"] as const;

/** The home page of a site the wizard built: a magazine's contents page, with the main review as its lead. */
function Contents({ brand, tagline, review, pages, base }: { brand: string; tagline: string | null; review: PublicPageSummary; pages: PublicPageSummary[]; base: string }) {
  const listed = [
    ...ORDER.flatMap((type) => pages.filter((page) => page.page_type === type)),
    ...pages.filter((page) => page.kind !== "standard" && !page.page_type),
  ];
  return (
    <div className="contents">
      <section className="lead">
        <h1>{tagline || brand}</h1>
        <p className="standfirst">{review.summary}</p>
        <p className="cta"><Link className="button" href={`${base}/${review.slug}`}>Read the review</Link></p>
        <p className="disclosure">
          {brand} earns a commission on some purchases made through its links, at no extra cost to you. <Link href={`${base}/affiliate-disclosure`}>Read our disclosure</Link>
        </p>
      </section>
      {listed.length ? (
        <section className="toc" aria-labelledby="toc">
          <h2 id="toc">Also in this guide</h2>
          <ul>
            {listed.map((page) => (
              <li key={page.slug}>
                <h3><Link href={`${base}/${page.slug}`}>{page.title}</Link></h3>
                {page.summary ? <p>{page.summary}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
