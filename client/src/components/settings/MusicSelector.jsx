import React from "react";
import { toast } from "../../utils/toast";
import { useSettings } from "../../context/SettingsContext";
import { Icon } from "@iconify/react";
import MemoriesGallery, { GALLERY_LAYOUTS, legacyGalleryPhotos } from "../invitation/MemoriesGallery";

const CURATED_SOUNDTRACKS = [
  {
    name: "Lovely Piano Song",
    url: "https://en.freepd.cn/api/music/526f6d616e63652f4c6f76656c79205069616e6f20536f6e672e6d7033",
    icon: "mdi:piano",
    mood: "Soft romance",
  },
  {
    name: "Burt's Requiem",
    url: "https://en.freepd.cn/api/music/526f6d616e63652f427572742773205265717569656d2e6d7033",
    icon: "mdi:music-clef-treble",
    mood: "Classical strings",
  },
  {
    name: "Isolation Waltz",
    url: "https://en.freepd.cn/api/music/526f6d616e63652f49736f6c6174696f6e2057616c747a2e6d7033",
    icon: "mdi:music-clef-treble",
    mood: "Slow waltz",
  },
  {
    name: "Champ de tournesol",
    url: "https://en.freepd.cn/api/music/526f6d616e63652f4368616d7020646520746f75726e65736f6c2e6d7033",
    icon: "mdi:flower-tulip-outline",
    mood: "Romantic classical",
  },
  {
    name: "Horizon Flare",
    url: "https://en.freepd.cn/api/music/526f6d616e63652f486f72697a6f6e20466c6172652e6d7033",
    icon: "mdi:violin",
    mood: "Elegant instrumental",
  },
  {
    name: "Brothers Unite",
    url: "https://en.freepd.cn/api/music/526f6d616e63652f42726f746865727320556e6974652e6d7033",
    icon: "lucide:heart",
    mood: "Processional feel",
  },
];

const MusicSelector = () => {
  const {
    galleryPhotos,
    galleryLimit,
    gallerySettings,
    setGallerySettings,
    galleryCaptions,
    replaceGalleryPhoto,
    moveGalleryPhoto,
    setGalleryCaption,
    musicUrl,
    setMusicUrl,
    localAudioUrl,
    localAudioName,
    isFree,
    galleryInputRef,
    localAudioInputRef,
    handlePhotoUpload,
    removePhoto,
    handleLocalAudioUpload,
    clearLocalAudio,
    getSpotifyEmbedUrl,
  } = useSettings();
  const galleryLocked = !galleryLimit;
  const handleCuratedSelect = (url) => {
    const curatedUrls = CURATED_SOUNDTRACKS.map((track) => track.url);
    const isCustom = localAudioUrl || (musicUrl && !curatedUrls.includes(musicUrl));
    if (isCustom) {
      toast.dismiss();
      toast.info(
        ({ closeToast }) => (
          <div className="space-y-3 p-1">
            <p className="text-xs font-semibold text-white leading-relaxed">
              Selecting a curated soundtrack will replace your custom uploaded or linked song. Proceed?
            </p>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => {
                  clearLocalAudio();
                  setMusicUrl(url);
                  closeToast();
                  toast.success("Switched to curated soundtrack!");
                }}
                className="px-3 py-1.5 rounded-lg bg-[#D8B76A] text-[#070A13] text-[10px] font-bold uppercase tracking-wider hover:opacity-90 active:scale-95 transition"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={closeToast}
                className="px-3 py-1.5 rounded-lg bg-white/10 text-white text-[10px] font-bold uppercase tracking-wider hover:bg-white/20 transition"
              >
                Cancel
              </button>
            </div>
          </div>
        ),
        {
          position: "top-center",
          autoClose: false,
          closeOnClick: false,
          draggable: false,
          closeButton: false,
        }
      );
    } else {
      setMusicUrl(url);
    }
  };

  return (
    <div className="space-y-6">
      {/* Photo Gallery */}
      <div className="p-5 rounded-2xl border border-white/10 bg-[#0D1220] space-y-6">
        <div className="flex justify-between items-center">
          <h3 className="text-sm font-semibold uppercase tracking-widest text-[#D8B76A]">5. Gallery &amp; Memories</h3>
          {galleryLocked && (
            <span className="text-[9px] uppercase font-bold tracking-wider text-white/30 bg-white/5 px-2 py-0.5 rounded">
              Locked
            </span>
          )}
        </div>

        <div>
          <label className="block text-[10px] text-white/50 uppercase mb-2">
            Upload Gallery Photos ({galleryPhotos.length} / {galleryLimit})
          </label>
          <input
            ref={galleryInputRef}
            disabled={galleryLocked}
            type="file"
            multiple
            accept="image/*"
            onChange={handlePhotoUpload}
            className="w-full text-xs text-white/40 file:mr-3 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-xs file:font-semibold file:bg-[#D8B76A]/10 file:text-[#D8B76A] hover:file:bg-[#D8B76A]/20 disabled:opacity-30 disabled:cursor-not-allowed"
          />
          <p className="text-[9px] text-white/30 mt-1">
            {galleryLocked ? "Choose a plan to add gallery photos." : `Up to ${galleryLimit} photos. Large photos are resized and optimized, and location data is removed.`}
          </p>

          {/* Photos, in guest order, with captions */}
          {galleryPhotos.length > 0 && (
            <ol className="mt-4 space-y-3">
              {galleryPhotos.map((photo, index) => {
                const caption = galleryCaptions.find((item) => item.url === photo)?.caption || "";
                return (
                  <li key={`${photo}-${index}`} className="flex gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-2.5">
                    <img src={photo} alt={caption || `Gallery photo ${index + 1}`} className="h-16 w-16 shrink-0 rounded-lg object-cover" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <label className="block text-[10px] uppercase tracking-wider text-white/45">
                        Caption for photo {index + 1} (optional)
                        <input
                          type="text"
                          maxLength={140}
                          disabled={galleryLocked}
                          value={caption}
                          onChange={(e) => setGalleryCaption(photo, e.target.value)}
                          className="mt-1 w-full rounded-lg border border-white/10 bg-[#070A13] px-3 py-2 text-xs normal-case tracking-normal text-white outline-none focus:border-[#D8B76A]/60"
                        />
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        <button type="button" disabled={galleryLocked || index === 0} onClick={() => moveGalleryPhoto(index, -1)} aria-label={`Move photo ${index + 1} earlier`} className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/10 text-white/70 transition hover:border-[#D8B76A]/50 hover:text-[#D8B76A] disabled:opacity-30"><Icon icon="lucide:arrow-up" className="h-3.5 w-3.5" /></button>
                        <button type="button" disabled={galleryLocked || index === galleryPhotos.length - 1} onClick={() => moveGalleryPhoto(index, 1)} aria-label={`Move photo ${index + 1} later`} className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/10 text-white/70 transition hover:border-[#D8B76A]/50 hover:text-[#D8B76A] disabled:opacity-30"><Icon icon="lucide:arrow-down" className="h-3.5 w-3.5" /></button>
                        <label className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-white/10 px-3 text-[11px] text-white/70 transition hover:border-[#D8B76A]/50 hover:text-[#D8B76A] ${galleryLocked ? "pointer-events-none opacity-30" : ""}`}>
                          <Icon icon="lucide:replace" className="h-3.5 w-3.5" />Replace
                          <input type="file" accept="image/*" className="sr-only" disabled={galleryLocked} aria-label={`Replace photo ${index + 1}`} onChange={(e) => { replaceGalleryPhoto(index, e.target.files?.[0]); e.target.value = ""; }} />
                        </label>
                        <button type="button" onClick={() => removePhoto(index)} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/10 px-3 text-[11px] text-red-200/80 transition hover:border-red-300/50 hover:text-red-200"><Icon icon="lucide:trash-2" className="h-3.5 w-3.5" />Remove</button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        {/* Section heading, layout and visibility */}
        <div className="space-y-4 border-t border-white/5 pt-4">
          <label className="flex items-center justify-between gap-3 text-xs text-white/80">
            <span>Show the gallery on the invitation</span>
            <input type="checkbox" role="switch" disabled={galleryLocked} checked={gallerySettings.visible} onChange={(e) => setGallerySettings((value) => ({ ...value, visible: e.target.checked }))} className="h-5 w-9 accent-[#D8B76A]" />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-[10px] uppercase tracking-wider text-white/45">
              Section heading
              <input type="text" maxLength={60} disabled={galleryLocked} placeholder="Our Gallery" value={gallerySettings.heading}
                onChange={(e) => setGallerySettings((value) => ({ ...value, heading: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#070A13] px-3 py-2 text-xs normal-case tracking-normal text-white outline-none focus:border-[#D8B76A]/60" />
              <span className="mt-1 block normal-case tracking-normal text-white/30">{gallerySettings.heading ? `${gallerySettings.heading.length} / 60` : "Guests see “Love Story · Our Gallery” until you write your own, such as Our Memories."}</span>
            </label>
            <label className="block text-[10px] uppercase tracking-wider text-white/45">
              Line under the heading (optional)
              <input type="text" maxLength={120} disabled={galleryLocked} value={gallerySettings.subheading}
                onChange={(e) => setGallerySettings((value) => ({ ...value, subheading: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#070A13] px-3 py-2 text-xs normal-case tracking-normal text-white outline-none focus:border-[#D8B76A]/60" />
            </label>
          </div>
          <div role="radiogroup" aria-label="Gallery layout" className="flex flex-wrap gap-2">
            {GALLERY_LAYOUTS.map(([key, title, icon]) => (
              <label key={key} className={`relative inline-flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-2 text-xs transition ${gallerySettings.layout === key ? "border-[#D8B76A] bg-[#D8B76A]/10 text-[#D8B76A]" : "border-white/10 text-white/70 hover:border-white/25"} ${galleryLocked ? "pointer-events-none opacity-40" : ""}`}>
                <input type="radio" name="legacy-gallery-layout" value={key} disabled={galleryLocked} checked={gallerySettings.layout === key} onChange={() => setGallerySettings((value) => ({ ...value, layout: key }))} className="sr-only" />
                <Icon icon={icon} className="h-3.5 w-3.5" />{title}
              </label>
            ))}
          </div>
          {galleryPhotos.length > 0 && (
            <div className={`rounded-2xl border border-white/10 bg-[#090D19] px-3 py-8 ${gallerySettings.visible ? "" : "opacity-45"}`} aria-label="Guest preview">
              <p className="mb-4 text-center text-[10px] uppercase tracking-widest text-white/35">{gallerySettings.visible ? "Guest preview" : "Hidden from guests"}</p>
              <MemoriesGallery
                photos={legacyGalleryPhotos(galleryPhotos, galleryCaptions)}
                kicker={gallerySettings.heading ? "" : "Love Story"}
                heading={gallerySettings.heading || "Our Gallery"}
                subheading={gallerySettings.subheading}
                layout={gallerySettings.layout}
                headingClassName="font-serif text-2xl text-white"
              />
            </div>
          )}
        </div>
      </div>

      {/* Background Music */}
      <div className="min-w-0 rounded-2xl border border-white/10 bg-[#0D1220] p-3 sm:p-5 space-y-4">
        <div className="flex min-w-0 items-start justify-between gap-3">
          <h3 className="min-w-0 text-sm font-semibold uppercase tracking-widest text-[#D8B76A] leading-snug">6. Background Music (Plus / Pro)</h3>
          {isFree && (
            <span className="shrink-0 rounded bg-white/5 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white/30">
              Locked
            </span>
          )}
        </div>

        <div className="space-y-4">
          {/* Curated MP3 Soundtracks */}
          <div>
            <label className="block text-[10px] text-white/50 uppercase mb-2">Royalty-free Background Soundtracks (Autoplays)</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {CURATED_SOUNDTRACKS.map((p) => {
                const isSelected = musicUrl === p.url;
                return (
                  <button
                    key={p.name}
                    type="button"
                    disabled={isFree}
                    onClick={() => handleCuratedSelect(p.url)}
                    className={`flex min-w-0 items-center gap-2 rounded-xl border p-2.5 text-left transition ${isSelected
                      ? "border-[#D8B76A] bg-[#D8B76A]/10 text-white"
                      : "border-white/10 bg-white/3 text-white/70 hover:border-white/20"
                      } disabled:opacity-30 disabled:cursor-not-allowed`}
                  >
                    <Icon icon={p.icon} className="text-lg text-[#D8B76A] shrink-0" />
                    <div className="min-w-0 truncate">
                      <p className="text-xs font-semibold truncate">{p.name}</p>
                      <p className="text-[8px] text-white/40 truncate font-mono">{p.mood}</p>
                    </div>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[8px] leading-relaxed text-white/35">
              These presets use FreePD public-domain/CC0-style tracks. For uploaded or linked songs, only use music you have permission to use.
            </p>
          </div>

          {/* Upload from Device */}
          <div className="rounded-xl border border-[#D8B76A]/20 bg-[#D8B76A]/5 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-1.5 text-[10px] text-[#D8B76A] uppercase font-bold tracking-wider">
                <Icon icon="mdi:cellphone-arrow-down" className="h-3.5 w-3.5" />
                Upload from Your Device
              </label>
              {localAudioUrl && (
                <button type="button" onClick={clearLocalAudio} className="text-[9px] uppercase tracking-wider text-red-400 hover:underline">Remove</button>
              )}
            </div>
            <input
              ref={localAudioInputRef}
              type="file"
              accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac"
              disabled={isFree}
              onChange={handleLocalAudioUpload}
              className="w-full text-xs text-white/50 file:mr-3 file:py-1.5 file:px-3 file:rounded-full file:border-0 file:text-[10px] file:font-semibold file:bg-[#D8B76A]/15 file:text-[#D8B76A] hover:file:bg-[#D8B76A]/25 disabled:opacity-30 disabled:cursor-not-allowed"
            />
            {localAudioName && (
              <p className="flex items-center gap-1.5 text-[9px] text-[#D8B76A]/80 font-semibold truncate">
                <Icon icon="lucide:music" className="h-3 w-3 shrink-0" />
                <span className="truncate">{localAudioName}</span>
              </p>
            )}
            <div className="bg-emerald-950/20 border border-emerald-500/20 rounded-lg p-2">
              <p className="flex items-start gap-1.5 text-[8px] text-emerald-200/70 leading-relaxed">
                <Icon icon="lucide:cloud" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span><strong>Cloudinary Cloud Hosting:</strong> Your uploaded song is securely saved in the cloud. Unlike Spotify widgets, uploaded soundtracks **will automatically play** for guests as soon as they open the welcome envelope!</span>
              </p>
            </div>
          </div>

          {/* Custom Input */}
          <div>
            <div className="flex justify-between items-center mb-1.5">
              <label className="block text-[10px] text-white/50 uppercase">Or Enter Custom Soundtrack Link</label>
              {musicUrl && !localAudioUrl && (
                <button
                  type="button"
                  onClick={() => setMusicUrl("")}
                  className="text-[9px] uppercase tracking-wider text-red-400 hover:underline"
                >
                  Clear Music
                </button>
              )}
            </div>
            <input
              type="text"
              disabled={isFree}
              placeholder="e.g. Spotify playlist link or direct MP3 URL"
              className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-xs text-white placeholder-white/30 outline-none focus:border-[#D8B76A]/60 disabled:opacity-40"
              value={localAudioUrl ? "" : musicUrl}
              onChange={(e) => setMusicUrl(e.target.value)}
              readOnly={!!localAudioUrl}
            />
            <p className="text-[8px] text-white/30 mt-1">
              Supports Spotify URLs or direct audio file URLs ending in .mp3, .m4a.
              Only link music you have permission to use.
            </p>
            {musicUrl && musicUrl.includes("res.cloudinary.com") && (
              <div className="mt-2 flex items-center gap-1.5 text-[9px] font-bold text-emerald-400 bg-emerald-950/30 border border-emerald-500/20 px-2 py-1 rounded-lg w-fit">
                <Icon icon="lucide:cloud" className="w-3.5 h-3.5 text-emerald-400" />
                <span>Securely hosted on Cloudinary (Enables guest autoplay!)</span>
              </div>
            )}
            {musicUrl && getSpotifyEmbedUrl(musicUrl) && (
              <div className="mt-2 flex items-center gap-1.5 text-[9px] font-semibold text-amber-300 bg-amber-950/30 border border-amber-500/20 px-2 py-1 rounded-lg w-fit">
                <Icon icon="lucide:alert-triangle" className="w-3.5 h-3.5 text-amber-400" />
                <span>Spotify Widget: Autoplay blocked by browsers. Guests must manually tap Play. Upload an MP3 above for automated playback.</span>
              </div>
            )}
          </div>

          {/* Real-time Music Preview */}
          {musicUrl && (
            <div className="pt-2 border-t border-white/5 space-y-2">
              <p className="text-[8px] text-white/40 uppercase tracking-widest mb-1.5">Preview Player</p>
              {getSpotifyEmbedUrl(musicUrl) ? (
                <>
                  <iframe
                    src={getSpotifyEmbedUrl(musicUrl)}
                    width="100%"
                    height="80"
                    frameBorder="0"
                    allowFullScreen=""
                    allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                    loading="lazy"
                    className="rounded-xl border border-white/10"
                    referrerPolicy="no-referrer-when-downgrade"
                  ></iframe>
                  <p className="flex items-start gap-1.5 text-[8px] text-white/40 leading-relaxed italic bg-white/3 p-2 rounded-lg border border-white/5">
                    <Icon icon="lucide:lightbulb" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D8B76A]" />
                    <span>Tip: If Spotify preview says "Page not found", it is a known Spotify security conflict with your logged-in browser session. Try viewing in an Incognito window or logging out of Spotify.</span>
                  </p>
                </>
              ) : (
                <audio
                  src={musicUrl}
                  controls
                  className="w-full h-8 rounded-lg bg-white/5 text-xs focus:outline-none"
                />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default MusicSelector;
