import { escapeHtml, renderMarkdown } from "@/core/content/markdown";

/** Notes and pictures inside a page (AW-15), as escaped HTML for the renderer. */
export interface PageMedia {
  notes: { id: string; kind: "test" | "observation"; note: string; happened_on: string; image_id: string | null; evidence_url: string | null }[];
  images: { id: string; alt: string; credit: string | null; source_url: string | null; width: number; height: number }[];
}
export const NO_MEDIA: PageMedia = { notes: [], images: [] };

export const longDate = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });

export function renderPage(body: string, options: { ctaHref?: string; linkBase: string; media: PageMedia }): string {
  const { ctaHref, linkBase, media } = options;
  const picture = (id: string | null) => {
    const image = media.images.find((candidate) => candidate.id === id);
    if (!image) return "";
    const credit = image.credit ? `<figcaption>${image.source_url ? `<a href="${escapeHtml(image.source_url)}" target="_blank" rel="noopener nofollow">${escapeHtml(image.credit)}</a>` : escapeHtml(image.credit)}</figcaption>` : "";
    return `<figure><img src="${escapeHtml(linkBase)}/media/${image.id}" alt="${escapeHtml(image.alt)}" width="${image.width}" height="${image.height}" loading="lazy" decoding="async">${credit}</figure>`;
  };
  return renderMarkdown(body, {
    ctaHref, linkBase,
    block: (name, id) => {
      if (name === "image") return picture(id) || undefined;
      const note = name === "note" ? media.notes.find((candidate) => candidate.id === id) : undefined;
      if (!note) return undefined;
      const evidence = note.evidence_url ? ` <a href="${escapeHtml(note.evidence_url)}" target="_blank" rel="noopener nofollow">See the evidence</a>` : "";
      return (
        `<aside class="ownnote"><p class="ownnote-head">${note.kind === "test" ? "What we did" : "What we noticed"}, <time datetime="${note.happened_on}">${longDate(note.happened_on)}</time></p>` +
        `<p>${escapeHtml(note.note).replace(/\n+/g, "<br>")}${evidence}</p>${picture(note.image_id)}</aside>`
      );
    },
  });
}
