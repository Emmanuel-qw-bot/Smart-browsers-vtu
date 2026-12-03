import fallbackSlide from "@/assets/data-vault-first-title.png.asset.json";

export const HOMEPAGE_SLIDES_BUCKET = "homepage-slides";
export const MAX_HOMEPAGE_SLIDES = 5;
export const FALLBACK_SLIDE_URL = fallbackSlide.url;

export type HomepageSlide = { id: string; storage_path: string; position: number; url: string };

// Table is new; typed loosely until generated types include it.
type LooseDb = { from: (t: string) => any; storage: any };

export async function loadHomepageSlides(): Promise<HomepageSlide[]> {
  const { supabase } = await import("@/integrations/supabase/client");
  const db = supabase as unknown as LooseDb;
  const { data, error } = await db.from("homepage_slides").select("id, storage_path, position").order("position").order("created_at");
  if (error || !data?.length) return [];
  const rows = data as Omit<HomepageSlide, "url">[];
  const { data: signed } = await db.storage.from(HOMEPAGE_SLIDES_BUCKET).createSignedUrls(rows.map((r) => r.storage_path), 60 * 60 * 24);
  return rows
    .map((r, i) => ({ ...r, url: (signed?.[i]?.signedUrl as string | undefined) ?? "" }))
    .filter((r) => r.url);
}
