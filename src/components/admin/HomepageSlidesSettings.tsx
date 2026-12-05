import { useEffect, useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { HOMEPAGE_SLIDES_BUCKET, MAX_HOMEPAGE_SLIDES, FALLBACK_SLIDE_URL, loadHomepageSlides, type HomepageSlide } from "@/components/landing/homepage-slides";

type LooseDb = { from: (t: string) => any; storage: any };

export function HomepageSlidesSettings() {
  const [slides, setSlides] = useState<HomepageSlide[]>([]);
  const [busy, setBusy] = useState(false);
  const refresh = () => loadHomepageSlides().then(setSlides).catch(() => setSlides([]));
  useEffect(() => { refresh(); }, []);

  async function db() {
    const { supabase } = await import("@/integrations/supabase/client");
    return supabase as unknown as LooseDb;
  }

  async function upload(file: File) {
    if (slides.length >= MAX_HOMEPAGE_SLIDES) { toast.error(`Maximum of ${MAX_HOMEPAGE_SLIDES} pictures.`); return; }
    if (!file.type.startsWith("image/")) { toast.error("Please choose a picture."); return; }
    if (file.size > 5 * 1024 * 1024) { toast.error("Picture must be 5MB or less."); return; }
    setBusy(true);
    try {
      const client = await db();
      const ext = file.name.split(".").pop() || "png";
      const path = `${crypto.randomUUID()}.${ext}`;
      const up = await client.storage.from(HOMEPAGE_SLIDES_BUCKET).upload(path, file, { contentType: file.type });
      if (up.error) throw up.error;
      const ins = await client.from("homepage_slides").insert({ storage_path: path, position: slides.length });
      if (ins.error) { await client.storage.from(HOMEPAGE_SLIDES_BUCKET).remove([path]); throw ins.error; }
      toast.success("Picture added to the homepage.");
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not upload. Has the homepage pictures update been applied?");
    } finally { setBusy(false); }
  }

  async function remove(slide: HomepageSlide) {
    setBusy(true);
    try {
      const client = await db();
      const del = await client.from("homepage_slides").delete().eq("id", slide.id);
      if (del.error) throw del.error;
      await client.storage.from(HOMEPAGE_SLIDES_BUCKET).remove([slide.storage_path]);
      toast.success("Picture removed.");
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not remove picture.");
    } finally { setBusy(false); }
  }

  return (
    <section className="mt-6 rounded-2xl border bg-card p-4 sm:p-6">
      <h2 className="font-display text-lg font-semibold">Homepage pictures</h2>
      <p className="mb-4 text-sm text-muted-foreground">The default Smart Browsers picture always appears first. You can add up to {MAX_HOMEPAGE_SLIDES} more pictures; they appear after the default and rotate every 2 seconds.</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="relative overflow-hidden rounded-xl border-2 border-primary"><img src={FALLBACK_SLIDE_URL} alt="Default homepage picture — always first" className="aspect-square w-full object-cover" /><span className="absolute inset-x-0 bottom-0 bg-primary px-2 py-1 text-center text-xs font-bold text-primary-foreground">Default · Always first</span></div>
        {slides.map((s, i) => (
          <div key={s.id} className="relative overflow-hidden rounded-xl border">
            <img src={s.url} alt={`Homepage picture ${i + 1}`} className="aspect-square w-full object-cover" />
            <Button type="button" size="icon" variant="destructive" disabled={busy} onClick={() => remove(s)} className="absolute right-1 top-1 size-8" aria-label={`Remove picture ${i + 1}`}><Trash2 className="size-4" /></Button>
          </div>
        ))}
        {slides.length < MAX_HOMEPAGE_SLIDES && (
          <label className="grid aspect-square cursor-pointer place-items-center rounded-xl border border-dashed text-center text-sm text-muted-foreground">
            <span><ImagePlus className="mx-auto mb-1 size-6" />{busy ? "Uploading..." : "Add picture"}</span>
            <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }} />
          </label>
        )}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">{slides.length}/{MAX_HOMEPAGE_SLIDES} additional pictures uploaded · 1 default picture always included</p>
    </section>
  );
}
