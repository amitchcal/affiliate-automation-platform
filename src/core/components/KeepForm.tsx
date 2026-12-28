"use client";

import { startTransition, useActionState } from "react";

export interface FormResult {
  problems: string[];
}

/**
 * A form that keeps what was typed when it is refused, and lists why beside
 * the button. The action returns the problems, or redirects when it has saved.
 */
export function KeepForm({
  action,
  children,
  className = "panel grid",
}: {
  action: (previous: FormResult, formData: FormData) => Promise<FormResult>;
  children: React.ReactNode;
  className?: string;
}) {
  const [state, dispatch, saving] = useActionState(action, { problems: [] });
  return (
    <form
      action={dispatch}
      className={className}
      autoComplete="off"
      onSubmit={(event) => {
        // Sent by hand, because React empties a form after its own submit.
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => dispatch(data));
      }}
    >
      {children}
      {saving ? <p className="hint wide" role="status">Saving…</p> : null}
      {!saving && state.problems.length ? (
        <div className="error wide" role="alert">
          <ul>{state.problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
        </div>
      ) : null}
    </form>
  );
}
