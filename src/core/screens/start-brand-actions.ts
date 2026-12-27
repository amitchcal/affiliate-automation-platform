"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { hasModule, isBusinessType } from "@/core/modules";
import { createClient } from "@/core/supabase/server";

/**
 * AW-04 (part of W-01): starts a brand from a name and a business type. The
 * domain, and everything else, comes later. Every action still needs approval,
 * because a brand without approval settings is approve-first (C-06).
 */
export async function startBrand(formData: FormData) {
  const clientId = String(formData.get("client_id") ?? "");
  const name = String(formData.get("name") ?? "").trim().replace(/\s+/g, " ");
  const type = formData.get("business_type");
  const back = (message: string): never => redirect(`/clients/${clientId}?error=${encodeURIComponent(message)}`);
  if (name.length < 2 || name.length > 60) back("Enter a working name of 2 to 60 characters. You can change it later.");
  if (!isBusinessType(type)) back("Choose the type of business.");

  const supabase = await createClient();
  const { data: brands, error: listError } = await supabase.from("brands").select("name").eq("client_id", clientId);
  if (listError) back("The brand was not started. Try again.");
  if ((brands ?? []).some((brand) => (brand.name as string).toLowerCase() === name.toLowerCase())) {
    back(`This client already has a brand called ${name}. Open it from the list, or choose another name.`);
  }
  const { data, error } = await supabase
    .from("brands")
    .insert({ client_id: clientId, name, business_type: type })
    .select("id")
    .single();
  if (error || !data) back("The brand was not started. Only the owner and operators can start one.");
  revalidatePath(`/clients/${clientId}`);
  redirect(`/brands/${data!.id}${hasModule(type as string, "affiliate") ? "/wizard" : ""}`);
}
