import Link from "next/link";
import { notFound } from "next/navigation";
import type { PageType } from "@/modules/affiliate/build/page-types";
import { themeStyle } from "@/modules/affiliate/build/themes";
import { getBrand, getPages, getSignup, getSite, isPreview, siteBase } from "@/modules/affiliate/site/public-site";
import { SignupForm } from "./SignupForm";
import "./fonts";
import "./site.css";

/** The menu of a site the launch wizard built, in reading order. */
const MENU: [PageType, string][] = [
  ["review", "Review"], ["comparison", "Alternatives"], ["best_for", "By need"], ["buying_guide", "How to choose"], ["faq", "Questions"], ["about", "About"],
];

/** The public shell of a brand's site: its name, and links to the standard pages (S-01, S-04). */
export default async function SiteLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ host: string }>;
}) {
  const host = decodeURIComponent((await params).host);
  const brand = await getBrand(host);
  if (!brand) notFound();

  const [base, pages, signup, preview, site] = await Promise.all([siteBase(host), getPages(host), getSignup(host), isPreview(), getSite(host)]);
  const style = themeStyle(site.theme);
  const menu = MENU.flatMap(([type, label]) => {
    const page = pages.find((candidate) => candidate.page_type === type);
    return page ? [{ slug: page.slug, label }] : [];
  });
  const standard = pages.filter((page) => page.kind === "standard");

  return (
    <div className="site" data-themed={style ? "yes" : undefined} style={style}>
      <a className="skip" href="#content">Skip to the page</a>
      <header className="site-header">
        <div className="wrap">
          <Link href={base || "/"} className="name">
            {brand.name}
          </Link>
          {menu.length ? (
            <nav aria-label="Main">
              {menu.map((item) => <Link key={item.slug} href={`${base}/${item.slug}`}>{item.label}</Link>)}
            </nav>
          ) : null}
        </div>
      </header>
      <main id="content">
        <div className="wrap">{children}</div>
      </main>
      <footer className="site-footer">
        <div className="wrap">
          {signup ? (
            <SignupForm
              brandName={brand.name}
              consentText={signup.consent_text}
              consentVersion={signup.consent_version}
              privacyHref={`${base}/privacy`}
            />
          ) : preview ? (
            <p className="fine">Preview. The email sign-up form, when it is on, shows on the live site only.</p>
          ) : null}
          {standard.length > 0 ? (
            <ul>
              {standard.map((page) => (
                <li key={page.slug}>
                  <Link href={`${base}/${page.slug}`}>{page.title}</Link>
                </li>
              ))}
            </ul>
          ) : null}
          <p className="fine">
            {brand.name} earns a commission on purchases made through links on this site, at no extra cost to you.
            {brand.operator ? ` Operated by ${brand.operator}.` : ""}
          </p>
        </div>
      </footer>
    </div>
  );
}
