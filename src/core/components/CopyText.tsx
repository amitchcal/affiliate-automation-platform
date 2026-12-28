"use client";

import { useRef, useState } from "react";

/** Prepared text with a Copy button. The text stays selectable where copying is blocked. */
export function CopyText({ label, text }: { label: string; text: string }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [message, setMessage] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setMessage("Copied.");
    } catch {
      area.current?.select();
      setMessage("Selected. Press Ctrl+C to copy.");
    }
  }
  return (
    <div className="stack tight">
      <label>
        {label}
        <textarea ref={area} className="short" readOnly value={text} />
      </label>
      <div className="split">
        <button type="button" className="quiet" onClick={copy}>Copy</button>
        <span className="hint" role="status">{message}</span>
      </div>
    </div>
  );
}
