import type { UnreadLine } from "@/modules/affiliate/research/candidates";

/** Pasted lines that were not used, each with its reason, so nothing disappears silently. */
export function UnreadLines({ lines }: { lines: unknown }) {
  const list = Array.isArray(lines) ? (lines as UnreadLine[]) : [];
  if (!list.length) return null;
  return (
    <section className="panel stack tight" data-unread>
      <h3>Lines that were not used in your last paste</h3>
      <ul>
        {list.map((line) => <li key={line.line}><strong>Line {line.line}:</strong> {line.reason} <span className="mono">{line.text}</span></li>)}
      </ul>
      <p className="hint">Correct them and paste them again, keeping the line that names the columns. What is already saved is updated, not doubled.</p>
    </section>
  );
}
