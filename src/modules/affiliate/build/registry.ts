import "server-only";
import { readFileSync } from "node:fs";
import { fakeResolverAllowed } from "@/core/domains/resolver";

/**
 * Asks the registry itself whether a domain is registered (AW-11), through
 * RDAP, the registries' official lookup service. Only .com and .net are asked
 * (Verisign runs both); anything else, and any failure, is "unknown". Free, no
 * key, and only these fixed addresses are ever called.
 * https://www.verisign.com/en_US/domain-names/registration-data-access-protocol/index.xhtml
 */
const REGISTRIES: Record<string, string> = {
  com: "https://rdap.verisign.com/com/v1/domain/",
  net: "https://rdap.verisign.com/net/v1/domain/",
};

export type Availability = "free" | "taken" | "unknown";
export interface RegistryAnswer {
  availability: Availability;
  source: string | null;
}

export type Lookup = (url: string) => Promise<number>;

export async function askRegistry(domain: string, lookup: Lookup): Promise<RegistryAnswer> {
  const labels = domain.split(".");
  const base = labels.length === 2 ? REGISTRIES[labels[1]] : undefined;
  if (!base) return { availability: "unknown", source: null };
  const url = base + encodeURIComponent(domain);
  try {
    const status = await lookup(url);
    if (status === 200) return { availability: "taken", source: url };
    // 404 is the registry's "no such domain". Any other answer says nothing about it.
    if (status === 404) return { availability: "free", source: url };
  } catch {
    // No connection or too slow: unknown, never guessed.
  }
  return { availability: "unknown", source: null };
}

/** The real lookup, or the test stack's file of answers (same guard as the fake DNS). */
export function registryLookup(env: Record<string, string | undefined> = process.env): Lookup {
  if (env.E2E_DNS_FAKE_FILE) {
    if (!fakeResolverAllowed(env)) throw new Error("STOP: the fake registry is for the local test stack only.");
    const file = env.E2E_DNS_FAKE_FILE;
    return async (url) => {
      const names = JSON.parse(readFileSync(file, "utf8")) as Record<string, { registered?: boolean }>;
      const entry = names[decodeURIComponent(url.split("/").pop() ?? "")];
      if (entry?.registered === undefined) throw new Error("no answer");
      return entry.registered ? 200 : 404;
    };
  }
  return async (url) =>
    (await fetch(url, { headers: { Accept: "application/rdap+json" }, redirect: "error", signal: AbortSignal.timeout(6_000), cache: "no-store" })).status;
}
