/**
 * Reads a pasted table: copied from a spreadsheet (tabs), a Markdown table
 * (bars) or CSV (commas). Lines keep their number, so a line that cannot be
 * read is reported rather than dropped (AW-08).
 */
export interface TableLine {
  line: number;
  text: string;
  cells: string[];
}

function splitCommas(text: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"' && quoted && text[i + 1] === '"') {
      cell += '"';
      i++;
    } else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) {
      cells.push(cell);
      cell = "";
    } else cell += char;
  }
  return [...cells, cell];
}

export function parseTable(text: string): TableLine[] {
  const lines = text.slice(0, 60_000).split(/\r?\n/).map((raw, index) => ({ line: index + 1, text: raw.trim() }));
  const used = lines.filter(({ text: t }) => t !== "" && !/^```/.test(t) && !/^\|?[\s:|-]*-{3,}[\s:|-]*$/.test(t));
  const split = used.some(({ text: t }) => t.includes("\t"))
    ? (t: string) => t.split("\t")
    : used.some(({ text: t }) => t.includes("|"))
      ? (t: string) => t.replace(/^\|/, "").replace(/\|$/, "").split("|")
      : splitCommas;
  return used.map((entry) => ({ ...entry, cells: split(entry.text).map((cell) => cell.trim().replace(/^\*\*(.*)\*\*$/, "$1")) }));
}

/** "Avg $/Conversion" and "avg conversion" are the same column. */
export const columnKey = (text: string) => text.toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();

const BLANK = /^(|-|–|—|n\/?a|unknown|not known|\?)$/i;
export const isBlank = (cell: string | undefined) => cell === undefined || BLANK.test(cell.trim());

/** "$1,234.50", "3.02%" and "60 days" as numbers; undefined when it is not one plain number. */
export function readNumber(cell: string): number | undefined {
  const match = /^[$₹£€]?\s*(-?\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|-?\d+(?:\.\d+)?)\s*(%|days?)?$/i.exec(cell.trim());
  return match ? Number(match[1].replace(/,/g, "")) : undefined;
}

export const isHttps = (text: string) => /^https:\/\/[^\s]+$/.test(text) && URL.canParse(text);
