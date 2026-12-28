import Link from "next/link";
import type { Finding } from "@/modules/affiliate/build/site-check";

/** Each problem with the rule, the text and what to do (AW-13). */
export function Findings({ findings, pageLink }: { findings: Finding[]; pageLink?: (finding: Finding) => string | undefined }) {
  return (
    <ul className="rows" data-findings={findings.length}>
      {findings.map((finding, index) => {
        const href = pageLink?.(finding);
        return (
          <li key={index} data-rule={finding.rule}>
            <strong>{finding.rule}</strong>
            {finding.text ? <>: <span className="mono">{finding.text.slice(0, 200)}</span></> : null}
            <div className="hint">
              {finding.page && pageLink ? <>{href ? <Link href={href}>{finding.page}</Link> : finding.page}. </> : null}
              {finding.fix}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
