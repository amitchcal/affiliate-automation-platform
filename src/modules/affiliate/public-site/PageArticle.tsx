import Link from "next/link";
import type { PageType } from "@/modules/affiliate/build/page-types";
import { longDate, renderPage, type PageMedia } from "@/modules/affiliate/site/media";

export interface ArticleView {
  kind: "standard" | "offer" | "article";
  page_type: PageType | null;
  title: string;
  summary: string | null;
  body: string;
  offer_name: string | null;
  published_at: string | null;
  media: PageMedia;
}

/**
 * One page as a visitor reads it. The live site, the preview and the wizard's
 * draft preview all use it, so what is approved is what is published. The
 * disclosure belongs to the template: no page can be published without it.
 */
export function PageArticle({ page, brand, base, ctaHref }: { page: ArticleView; brand: string; base: string; ctaHref?: string }) {
  const disclosure = <Link href={`${base}/affiliate-disclosure`}>Read our full disclosure</Link>;
  const compared = page.page_type === "comparison" || page.page_type === "best_for";
  const tested = page.media.notes.some((note) => note.kind === "test");
  return (
    <article>
      <h1>{page.title}</h1>
      {page.summary && page.kind !== "standard" ? <p className="standfirst">{page.summary}</p> : null}
      {page.kind === "offer" ? (
        <p className="disclosure">
          <strong>Disclosure:</strong> {brand} earns a commission if you buy {compared && page.offer_name ? page.offer_name : null} through the links on this
          page, at no extra cost to you. {compared ? "The other products listed do not pay us. " : null}
          {brand} is an independent affiliate; this is not the seller's official website. {disclosure}.
        </p>
      ) : page.kind === "article" && page.page_type !== "about" ? (
        <p className="disclosure">
          <strong>Disclosure:</strong> Some pages on this site contain affiliate links, which pay {brand} a commission. {disclosure}. This page is general
          information, not professional advice.
        </p>
      ) : null}
      <div className="prose" dangerouslySetInnerHTML={{ __html: renderPage(page.body, { ctaHref, linkBase: base, media: page.media }) }} />
      {page.page_type && page.page_type !== "about" ? (
        <p className="howweknow">
          <strong>How we know this.</strong> {tested ? "From our own dated test, and from pages the makers publish." : "From pages the makers publish. We say so where a note is our own."}
          {page.published_at ? <> Last updated {longDate(page.published_at)}.</> : null}
        </p>
      ) : null}
    </article>
  );
}
