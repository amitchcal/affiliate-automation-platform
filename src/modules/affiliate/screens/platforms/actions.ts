"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/core/supabase/server";
import { readPlatformForm } from "@/modules/affiliate/platforms/platform-form";
import { platformRefusal } from "@/modules/affiliate/platforms/platforms";

export interface PlatformFormState {
  problems: string[];
  /** What was typed, so a refused form comes back filled in. */
  values: Record<string, string> | null;
  attempt: number;
}

/** AW-07: adds or updates a platform. The database allows only the owner and saves all of it or none. */
export async function savePlatform(previous: PlatformFormState, formData: FormData): Promise<PlatformFormState> {
  const values = Object.fromEntries([...formData.entries()].filter((entry): entry is [string, string] => typeof entry[1] === "string" && !entry[0].startsWith("$")));
  const refuse = (problems: string[]): PlatformFormState => ({ problems, values, attempt: previous.attempt + 1 });

  const { payload, problems } = readPlatformForm(formData, new Date().toISOString().slice(0, 10));
  if (problems.length) return refuse(problems);
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_platform", { p_platform: String(formData.get("platform_id") ?? "") || null, p: payload });
  if (error) return refuse([platformRefusal(error.message)]);
  revalidatePath("/platforms");
  redirect(`/platforms?notice=${encodeURIComponent(`${payload.name} saved.`)}`);
}
