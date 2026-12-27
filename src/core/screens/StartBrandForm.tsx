import { BUSINESS_TYPES } from "@/core/modules";
import { startBrand } from "./start-brand-actions";

/** Starts a brand with only a name and a type (AW-04, W-01). */
export function StartBrandForm({ clientId }: { clientId: string }) {
  return (
    <section className="stack" aria-labelledby="start-brand">
      <div>
        <h2 id="start-brand">Start a new brand</h2>
        <p className="lede">A working name is enough. The launch wizard helps with everything else, including the domain.</p>
      </div>
      <form action={startBrand} className="panel inline" autoComplete="off">
        <input type="hidden" name="client_id" value={clientId} />
        <label>
          Working name
          <input type="text" name="name" required minLength={2} maxLength={60} placeholder="For example: Desk Tools Guide" />
        </label>
        <label>
          Type of business
          <select name="business_type" defaultValue="affiliate">
            {BUSINESS_TYPES.map((type) => (
              <option key={type.value} value={type.value}>{type.label}</option>
            ))}
          </select>
        </label>
        <button type="submit">Start the brand</button>
      </form>
    </section>
  );
}
