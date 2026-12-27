"use client";

import { useEffect, useRef, useState } from "react";

export interface DraftResult {
  ok: boolean;
  message: string;
}

/**
 * A step's form that saves itself as it is filled in (AW-02, W-03): a moment
 * after the last change, and at once when a field is left or the page is
 * hidden. Pressing the button saves too, checks the answers, and moves on.
 */
export function AutoSaveForm({
  action,
  saveDraft,
  children,
}: {
  action: (formData: FormData) => Promise<void>;
  saveDraft: (formData: FormData) => Promise<DraftResult>;
  children: React.ReactNode;
}) {
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const [state, setState] = useState<DraftResult | null>(null);

  function cancel() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }
  // One save at a time and in order, so an older answer never overwrites a newer one.
  function saveNow() {
    if (!timer.current || !form.current) return;
    cancel();
    const data = new FormData(form.current);
    queue.current = queue.current.then(async () => {
      try {
        setState(await saveDraft(data));
      } catch {
        setState({ ok: false, message: "Not saved. Check your connection; the next change tries again." });
      }
    });
  }
  function changed() {
    cancel();
    setState({ ok: true, message: "Saving…" });
    timer.current = setTimeout(saveNow, 700);
  }

  // The listener always calls the latest saveNow. It is set up once: redrawing
  // the form must never cancel a save that is still waiting.
  const latest = useRef(saveNow);
  latest.current = saveNow;
  useEffect(() => {
    const hidden = () => document.visibilityState === "hidden" && latest.current();
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      cancel();
    };
  }, []);

  return (
    <form ref={form} action={action} onChange={changed} onBlur={saveNow} onSubmit={cancel} className="panel grid" autoComplete="off">
      {children}
      <p className={state && !state.ok ? "error wide" : "hint wide savestate"} role="status" data-autosave>
        {state?.message ?? "Your answers save as you type. You can close this page and come back."}
      </p>
    </form>
  );
}
