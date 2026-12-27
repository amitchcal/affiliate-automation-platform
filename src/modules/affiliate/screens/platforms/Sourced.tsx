/** A figure with where it came from and when it was checked, or "Unknown" and how to find it. */
export function Sourced({ value, source, checked, note }: { value?: string | null; source?: string | null; checked?: string | null; note?: string | null }) {
  return (
    <>
      <span className={value ? undefined : "unknownvalue"}>{value ?? "Unknown"}</span>
      {note ? <span className="hint block">{note}</span> : null}
      {value && source ? (
        <span className="hint block">
          <a href={source} target="_blank" rel="noopener noreferrer">Source</a>, checked {checked}
        </span>
      ) : null}
    </>
  );
}
