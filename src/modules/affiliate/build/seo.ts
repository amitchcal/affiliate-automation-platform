/** What search engines read (AW-12): the sitemap, robots.txt and structured data. No ratings, prices or reviews are ever declared. */

export interface IndexedPage {
  slug: string;
  published_at?: string | null;
}
const xml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

export function sitemap(host: string, pages: IndexedPage[]): string {
  const entry = (path: string, date?: string | null) => `  <url><loc>${xml(`https://${host}/${path}`)}</loc>${date ? `<lastmod>${xml(date.slice(0, 10))}</lastmod>` : ""}</url>`;
  const newest = pages.map((page) => page.published_at ?? "").sort().at(-1);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[entry("", newest), ...pages.map((page) => entry(page.slug, page.published_at))].join("\n")}\n</urlset>\n`;
}

export const robots = (host: string) => `User-agent: *\nDisallow: /go/\n\nSitemap: https://${host}/sitemap.xml\n`;

/** Questions and answers from a page's "### Question" headings. */
export function questions(body: string): { question: string; answer: string }[] {
  return body.split(/^### /m).slice(1).map((part) => {
    const [question, ...rest] = part.split("\n");
    const answer = rest.join("\n").split(/^#{2,3} |^More: /m)[0].replace(/\[\[[^\]]*\]\]/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
    return { question: question.trim(), answer };
  }).filter((item) => item.question && item.answer);
}

export function structuredData(input: {
  host: string; brand: string; description?: string | null;
  page?: { slug: string; title: string; description: string; type: string | null; published_at: string | null; body: string };
}): object {
  const site = `https://${input.host}`;
  const publisher = { "@type": "Organization", "@id": `${site}/#publisher`, name: input.brand, url: `${site}/` };
  if (!input.page) {
    return { "@context": "https://schema.org", "@graph": [publisher, { "@type": "WebSite", name: input.brand, url: `${site}/`, ...(input.description ? { description: input.description } : {}), publisher: { "@id": publisher["@id"] } }] };
  }
  const { slug, title, description, type, published_at, body } = input.page;
  const url = `${site}/${slug}`;
  const crumbs = { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: input.brand, item: `${site}/` }, { "@type": "ListItem", position: 2, name: title, item: url }] };
  const main =
    type === "faq"
      ? { "@type": "FAQPage", url, mainEntity: questions(body).map((item) => ({ "@type": "Question", name: item.question, acceptedAnswer: { "@type": "Answer", text: item.answer } })) }
      : type === "about"
        ? { "@type": "AboutPage", url, name: title, description }
        : { "@type": "Article", headline: title.slice(0, 110), description, mainEntityOfPage: url, ...(published_at ? { datePublished: published_at, dateModified: published_at } : {}), author: { "@id": publisher["@id"] }, publisher: { "@id": publisher["@id"] } };
  return { "@context": "https://schema.org", "@graph": [publisher, main, crumbs] };
}

/** JSON that is safe inside a <script> element. */
export const scriptJson = (data: object) => JSON.stringify(data).replace(/</g, "\\u003c").replace(/\u2028|\u2029/g, "");
