import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import "./memoriesGallery.css";

// Gallery & Memories: the original wedding's Slideshow of Memories, shared by both
// dashboards. Photos are { url, caption }. Layouts: slideshow (the original crossfade with
// autoplay, counter, progress bars and thumbnails), grid and masonry.
const AUTOPLAY_MS = 4000;
const prefersLessMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function Slideshow({ photos, label }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = photos.length;
  const current = Math.min(index, count - 1);
  const step = (by) => setIndex((value) => (Math.min(value, count - 1) + by + count) % count);
  useEffect(() => {
    if (count <= 1 || paused || prefersLessMotion()) return undefined;
    const timer = setInterval(() => { if (!document.hidden) setIndex((value) => (Math.min(value, count - 1) + 1) % count); }, AUTOPLAY_MS);
    return () => clearInterval(timer);
  }, [count, paused]);
  const caption = photos[current]?.caption;
  return <div className="memories-card invite-feature-card invite-gallery-card" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
    onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
    <div className="memories-frame invite-gallery-frame" role="group" aria-roledescription="slideshow" aria-label={label}>
      {photos.map((photo, i) => <img key={`${photo.url}-${i}`} src={photo.url} alt={photo.caption || `Photo ${i + 1} of ${count}`} aria-hidden={i !== current}
        className={`memories-slide${i === current ? " is-current" : ""}`} loading={i === 0 ? "eager" : "lazy"} decoding="async" />)}
      <div className="memories-shade is-top" aria-hidden="true" /><div className="memories-shade is-bottom" aria-hidden="true" />
      <div className="memories-counter" aria-live="polite"><Icon icon="lucide:images" aria-hidden="true" />{current + 1} / {count}</div>
      {count > 1 && <>
        <button type="button" className="memories-control is-prev invite-gallery-control" onClick={() => step(-1)} aria-label="Previous photo"><Icon icon="lucide:chevron-left" aria-hidden="true" /></button>
        <button type="button" className="memories-control is-next invite-gallery-control" onClick={() => step(1)} aria-label="Next photo"><Icon icon="lucide:chevron-right" aria-hidden="true" /></button>
      </>}
      <div className="memories-foot">
        {caption && <p className="memories-caption" key={current}>{caption}</p>}
        {count > 1 && <div className="memories-progress">{photos.map((_, i) => <button key={i} type="button" className={i === current ? "is-current" : ""} onClick={() => setIndex(i)} aria-label={`Go to photo ${i + 1}`} aria-current={i === current} />)}</div>}
      </div>
    </div>
    {count > 1 && <div className="memories-thumbs invite-gallery-thumbs">{photos.map((photo, i) => <button key={`${photo.url}-${i}`} type="button" className={i === current ? "is-current" : ""}
      onClick={() => setIndex(i)} aria-label={`Show photo ${i + 1}`}><img src={photo.url} alt="" loading="lazy" decoding="async" /></button>)}</div>}
  </div>;
}

function Tiles({ photos, layout }) {
  return <ul className={`memories-tiles is-${layout}`}>{photos.map((photo, i) => <li key={`${photo.url}-${i}`} style={{ "--i": i }}>
    <figure><img src={photo.url} alt={photo.caption || `Photo ${i + 1} of ${photos.length}`} loading="lazy" decoding="async" />{photo.caption && <figcaption>{photo.caption}</figcaption>}</figure>
  </li>)}</ul>;
}

export default function MemoriesGallery({ photos = [], kicker = "", heading = "Gallery", subheading = "", layout = "slideshow", className = "", headingClassName = "" }) {
  const list = photos.filter((photo) => photo?.url);
  if (!list.length) return null;
  const shown = ["grid", "masonry"].includes(layout) ? layout : "slideshow";
  return <section className={`memories-section download-exclude ${className}`} aria-label={heading}>
    {kicker && <p className="memories-kicker">{kicker}</p>}
    <h2 className={`memories-heading ${headingClassName}`}>{heading}</h2>
    {subheading && <p className="memories-subheading">{subheading}</p>}
    {shown === "slideshow" ? <Slideshow photos={list} label={heading} /> : <Tiles photos={list} layout={shown} />}
  </section>;
}

// Original wedding photos are plain URLs; captions are stored separately by URL.
export const legacyGalleryPhotos = (urls = [], captions = []) => {
  const byUrl = new Map((captions || []).map((item) => [item.url, item.caption]));
  return (urls || []).filter(Boolean).map((url) => ({ url, caption: byUrl.get(url) || "" }));
};
export const GALLERY_LAYOUTS = [["slideshow", "Slideshow", "lucide:gallery-horizontal-end"], ["grid", "Grid", "lucide:layout-grid"], ["masonry", "Masonry", "lucide:layout-dashboard"]];
