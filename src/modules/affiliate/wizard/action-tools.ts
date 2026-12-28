import "server-only";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormResult } from "@/core/components/KeepForm";
import { createClient } from "@/core/supabase/server";
import { loadSteps } from "@/core/wizard/store";
import { requireAffiliate } from "@/modules/affiliate/guard";

/** What the wizard's saves from Step 4 on share. */
export const today = () => new Date().toISOString().slice(0, 10);
export const refuse = (...problems: string[]): FormResult => ({ problems });
export const text = (formData: FormData, name: string) => String(formData.get(name) ?? "").trim();

export async function open(formData: FormData) {
  const brandId = text(formData, "brand_id");
  const supabase = await createClient();
  await requireAffiliate(supabase, brandId);
  const steps = await loadSteps(supabase, brandId);
  const answers = (key: string) => steps.find((row) => row.step_key === key)?.answers ?? {};
  const isDone = (key: string) => steps.some((row) => row.step_key === key && row.status === "done");
  return { brandId, supabase, answers, isDone };
}
export type Opened = Awaited<ReturnType<typeof open>>;

export function go(brandId: string, step: string, kind: "notice" | "error", message: string): never {
  revalidatePath(`/brands/${brandId}`, "layout");
  redirect(`/brands/${brandId}/wizard${step ? `/${step}` : ""}?${kind}=${encodeURIComponent(message)}`);
}
