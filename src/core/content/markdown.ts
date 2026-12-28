/**
 * A deliberately small Markdown renderer for site pages (S-02, S-06).
 *
 * Page bodies are written by people and, later, by agents, so the renderer
 * escapes all HTML first and then adds back only the handful of elements a
 * page needs. Nothing in a page body can inject script or markup.
 *
 * Supported: "## " and "### " headings, "- " lists, "1. " lists, paragraphs,
 * **bold**, [text](url), pipe tables, a call-to-action line: [[cta:Button label]],
 * and lines such as [[note:id]], which the caller turns into a block (AW-15).
 */

export interface RenderOptions {
  /** Where the page's call-to-action button points, e.g. "/go/offer-slug". */
  ctaHref?: string;
  /** Put before links to the site's own pages: "/site/example.com" in a preview. */
  linkBase?: string;
  /** Ready HTML for [[name:id]] lines. Without an answer the line is left out. The caller escapes. */
  block?: (name: string, id: string) => string | undefined;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Only web, mail, and same-site links are allowed. */
export function safeUrl(url: string): string | undefined {
  const trimmed = url.trim();
  if (/^(https?:\/\/|mailto:)/i.test(trimmed)) return trimmed;
  if (/^\/(?!\/)/.test(trimmed)) return trimmed;
  return undefined;
}

function inline(escaped: string, linkBase = ""): string {
  return escaped
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (whole, label: string, url: string) => {
      const href = safeUrl(url.replace(/&amp;/g, "&"));
      if (!href) return label;
      const external = /^https?:/i.test(href);
      return `<a href="${escapeHtml(href.startsWith("/") ? linkBase + href : href)}"${external ? ' target="_blank" rel="noopener nofollow"' : ""}>${label}</a>`;
    })
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

const CTA = /^\[\[cta:(.+)\]\]$/;
const BLOCK = /^\[\[([a-z]+):([^\]]+)\]\]$/;
const TABLE_ROW = /^\|(.+)\|$/;
const TABLE_RULE = /^\|(?:\s*:?-{3,}:?\s*\|)+$/;

export function renderMarkdown(source: string, options: RenderOptions = {}): string {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const html: string[] = [];
  let paragraph: string[] = [];
  let list: { tag: "ul" | "ol"; items: string[] } | undefined;
  let table: string[][] = [];
  const text = (raw: string) => inline(escapeHtml(raw), options.linkBase);

  const flushParagraph = () => {
    if (paragraph.length) html.push(`<p>${paragraph.join("<br>")}</p>`);
    paragraph = [];
  };
  const flushList = () => {
    if (list) html.push(`<${list.tag}>${list.items.map((item) => `<li>${item}</li>`).join("")}</${list.tag}>`);
    list = undefined;
  };
  const flushTable = () => {
    if (table.length) {
      const [head, ...rows] = table;
      const columns = head.map((_, index) => index);
      html.push(
        `<div class="table" tabindex="0" role="region" aria-label="Table"><table><thead><tr>${columns.map((i) => (head[i] ? `<th scope="col">${text(head[i])}</th>` : "<td></td>")).join("")}</tr></thead>` +
          `<tbody>${rows.map((row) => `<tr>${columns.map((i) => (i === 0 ? `<th scope="row">${text(row[i] ?? "")}</th>` : `<td>${text(row[i] ?? "")}</td>`)).join("")}</tr>`).join("")}</tbody></table></div>`,
      );
    }
    table = [];
  };
  const flush = () => {
    flushParagraph();
    flushList();
    flushTable();
  };

  for (const raw of lines) {
    const line = raw.trim();

    if (line === "") {
      flush();
      continue;
    }

    const cta = line.match(CTA);
    if (cta) {
      flush();
      if (options.ctaHref) {
        html.push(
          `<p class="cta"><a class="button" href="${escapeHtml(options.ctaHref)}" target="_blank" rel="sponsored nofollow noopener">${escapeHtml(cta[1].trim())}</a>` +
            `<span class="cta-note">Affiliate link. Opens the seller's website in a new tab.</span></p>`,
        );
      }
      continue;
    }

    const block = line.match(BLOCK);
    if (block) {
      flush();
      const ready = options.block?.(block[1], block[2]);
      if (ready) html.push(ready);
      continue;
    }

    const row = line.match(TABLE_ROW);
    if (row) {
      flushParagraph();
      flushList();
      if (!TABLE_RULE.test(line)) table.push(row[1].split("|").map((cell) => cell.trim()));
      continue;
    }
    flushTable();

    const heading = line.match(/^(#{2,3})\s+(.+)$/);
    if (heading) {
      flush();
      const tag = heading[1].length === 2 ? "h2" : "h3";
      html.push(`<${tag}>${text(heading[2])}</${tag}>`);
      continue;
    }

    const bullet = line.match(/^[-*]\s+(.+)$/);
    const numbered = line.match(/^\d+[.)]\s+(.+)$/);
    if (bullet || numbered) {
      flushParagraph();
      const tag = bullet ? "ul" : "ol";
      if (list && list.tag !== tag) flushList();
      list ??= { tag, items: [] };
      list.items.push(text((bullet ?? numbered)![1]));
      continue;
    }

    flushList();
    paragraph.push(text(line));
  }
  flush();
  return html.join("\n");
}
