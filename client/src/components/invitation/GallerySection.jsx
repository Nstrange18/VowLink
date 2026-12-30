import MemoriesGallery, { legacyGalleryPhotos } from "./MemoriesGallery";

// The original wedding's Slideshow of Memories. With no settings saved it looks as it always
// has: "Love Story / Our Gallery" as a slideshow. Couples on Plus and Pro can rename it,
// add captions, choose grid or masonry, or hide it.
const GallerySection = ({ galleryPhotos, galleryCaptions, settings }) => {
  if (settings?.hidden) return null;
  return (
    <div className="invite-section px-4 py-16 bg-[#090D19] border-t border-white/5 relative z-10 flex flex-col items-center download-exclude">
      <MemoriesGallery
        photos={legacyGalleryPhotos(galleryPhotos, galleryCaptions)}
        kicker={settings?.heading ? "" : "Love Story"}
        heading={settings?.heading || "Our Gallery"}
        subheading={settings?.subheading || ""}
        layout={settings?.layout || "slideshow"}
        className="w-full"
        headingClassName="font-serif text-3xl sm:text-4xl text-white"
      />
    </div>
  );
};

export default GallerySection;
