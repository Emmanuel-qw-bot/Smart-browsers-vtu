import { useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";
import { FALLBACK_SLIDE_URL, loadHomepageSlides } from "./homepage-slides";

export function HomepageSlideshow() {
  const [urls, setUrls] = useState<string[]>([FALLBACK_SLIDE_URL]);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    let active = true;
    loadHomepageSlides().then((slides) => { if (active) { setUrls([FALLBACK_SLIDE_URL, ...slides.map((s) => s.url)]); setIndex(0); } }).catch(() => {});
    setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!playing || urls.length < 2) return;
    const id = setInterval(() => setIndex((i) => (i + 1) % urls.length), 2000);
    return () => clearInterval(id);
  }, [playing, urls.length]);

  return (
    <section aria-label="Smart Browsers highlights" className="relative mt-6 w-full max-w-sm overflow-hidden rounded-3xl border bg-card shadow-soft">
      <div className="flex transition-transform duration-700 ease-out" style={{ transform: `translateX(-${index * 100}%)` }}>
        {urls.map((url, i) => (
          <img key={url} src={url} alt={i === 0 && url === FALLBACK_SLIDE_URL ? "Smart Browsers — the first VTU platform with on-demand partial data vault redemption" : `Smart Browsers highlight ${i + 1}`} width={666} height={654} loading={i === 0 ? "eager" : "lazy"} className="h-auto w-full shrink-0 object-cover" />
        ))}
      </div>
      {urls.length > 1 && (
        <div className="absolute inset-x-0 bottom-2 flex items-center justify-center gap-2">
          {urls.map((_, i) => (
            <button key={i} type="button" aria-label={`Show picture ${i + 1}`} onClick={() => { setIndex(i); setPlaying(false); }} className={`size-2.5 rounded-full ${i === index ? "bg-primary" : "bg-white/70"}`} />
          ))}
          <button type="button" onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Pause pictures" : "Play pictures"} className="ml-1 grid size-7 place-items-center rounded-full bg-black/50 text-white">
            {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
          </button>
        </div>
      )}
    </section>
  );
}
