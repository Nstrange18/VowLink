import React from "react";
import { Link, useLocation } from "react-router-dom";
import { toast } from "../../utils/toast";
import { SettingsProvider, useSettings } from "../../context/SettingsContext";
import AiBackgroundGenerator from "../../components/settings/AiBackgroundGenerator";
import { Icon } from "@iconify/react";
import WeddingDesignLibrary from "./WeddingDesignLibrary";

const AdminTemplatesPageContent = () => {
  const location = useLocation();
  const {
    storedUser,
    cardTheme,
    setCardTheme,
    customCardBg,
    setCustomCardBg,
    savedCardBg,
    savedCardTheme,
    setCustomTextColor,
    setCustomTextAlign,
    setUserHasCustomTextColor,
    setUserHasCustomAlignment,
    getSmartTextColor,
    watch,
    onSubmit,
    isSubmitting,
  } = useSettings();

  React.useEffect(() => {
    if (location.hash === "#ai-backgrounds") {
      // Small timeout to ensure DOM is fully rendered before scrolling
      const timer = setTimeout(() => {
        const element = document.getElementById("ai-backgrounds");
        if (element) {
          element.scrollIntoView({ behavior: "smooth" });
        }
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [location.hash]);

  const hasUnsavedChanges = customCardBg !== savedCardBg || cardTheme !== savedCardTheme;

  const handleResetToPlain = () => {
    setCustomCardBg("");
    setCardTheme("plain");
    
    const smartColor = getSmartTextColor("plain", "");
    setCustomTextColor(smartColor);
    setUserHasCustomTextColor(false);
    setCustomTextAlign("center");
    setUserHasCustomAlignment(false);

    toast.info("Selected Plain solid background template.", {
      toastId: "template-selected-plain",
    });
  };

  const handleSaveChanges = async () => {
    try {
      //onSubmit expects the form values from react-hook-form
      await onSubmit(watch());
    } catch (err) {
      console.error("Failed to save template changes:", err);
    }
  };

  const handleCancelChanges = () => {
    setCustomCardBg(savedCardBg);
    setCardTheme(savedCardTheme);
    
    // Reset to last saved states
    setCustomTextColor(storedUser.customTextColor || "#1A2E4A");
    setUserHasCustomTextColor(storedUser.userHasCustomTextColor || false);
    setCustomTextAlign(storedUser.customTextAlign || "center");
    setUserHasCustomAlignment(storedUser.userHasCustomAlignment || false);

    toast.info("Changes discarded.");
  };

  const WEDDING_COLORS = [
    { name: "Burgundy", hex: "#800020" },
    { name: "Emerald Green", hex: "#004B23" },
    { name: "Navy Blue", hex: "#0A1128" },
    { name: "Royal Blue", hex: "#1D3557" },
    { name: "Teal", hex: "#006466" },
    { name: "Hunter Green", hex: "#1A3A2B" },
    { name: "Dusty Blue", hex: "#8E9AAF" },
    { name: "Sage Green", hex: "#9DBEBB" },
    { name: "Mint Green", hex: "#E8F1F2" },
    { name: "Lilac", hex: "#C8B6E2" },
    { name: "Lavender", hex: "#E8D7F1" },
    { name: "Plum", hex: "#4A154B" },
    { name: "Dusty Rose", hex: "#DCAE96" },
    { name: "Blush Pink", hex: "#F3C68F" },
    { name: "Coral", hex: "#F26419" },
    { name: "Peach", hex: "#FDE24F" },
    { name: "Terracotta", hex: "#E76F51" },
    { name: "Rust", hex: "#BC4749" },
    { name: "Mustard Gold", hex: "#E9C46A" },
    { name: "Champagne Gold", hex: "#F4A261" },
    { name: "Bronze", hex: "#B58A63" },
    { name: "Chocolate Brown", hex: "#4D382A" },
    { name: "Taupe", hex: "#A8A297" },
    { name: "Cream", hex: "#F7F5F0" },
    { name: "Ivory", hex: "#FFFFF0" },
    { name: "White", hex: "#FFFFFF" },
    { name: "Silver", hex: "#E2E8F0" },
    { name: "Charcoal Grey", hex: "#2E3A59" },
    { name: "Midnight Black", hex: "#070A13" },
  ];

  return (
    <div className="templates-gallery-page p-4 sm:p-8 max-w-6xl mx-auto text-white pb-10">
      {/* Header */}
      <div className="mb-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <Link
            to="/admin/settings"
            className="text-[10px] uppercase font-bold tracking-widest text-[#D8B76A] hover:underline flex items-center gap-1.5 mb-2"
          >
            <Icon icon="lucide:arrow-left" className="w-3 h-3 text-[#D8B76A]" /> Back to Settings
          </Link>
          <h2 className="font-serif text-3xl sm:text-4xl">Invitation designs</h2>
          <p className="text-white/40 text-xs sm:text-sm mt-1 leading-relaxed">
            Choose any of the 88 designs, original or new. Every one is open on every plan.
          </p>
        </div>

      </div>

      {storedUser && <WeddingDesignLibrary account={storedUser} />}
      {/* The original card: every original background is now in the one picker above. This keeps
          the couple's own card, with its fine-tuning, reachable and explains how it relates. */}
      <section className="original-card-panel mb-10 rounded-2xl border border-white/10 bg-[#0D1220] p-5 sm:p-6" aria-labelledby="original-card-title">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-2xl">
            <h3 id="original-card-title" className="font-serif text-2xl">Your original card</h3>
            <p className="mt-1 text-sm leading-relaxed text-white/55">
              Every original background is now in the picker above, with the same preview, openings and image download as the new designs. Your original card is kept as it was, with the text sizes, positions and colours you fine-tuned in Settings. Guests see it whenever no design is saved above.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Link to="/admin/settings" className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-xs font-semibold text-white/80 transition hover:border-[#D8B76A]/50 hover:text-[#D8B76A]">
              <Icon icon="lucide:sliders-horizontal" className="h-4 w-4" />Fine-tune in Settings
            </Link>
            <button type="button" onClick={handleResetToPlain} aria-pressed={cardTheme === "plain"}
              className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold transition ${cardTheme === "plain" ? "border-[#D8B76A] bg-[#D8B76A] text-[#070A13]" : "border-white/10 bg-white/5 text-white/80 hover:border-[#D8B76A]/50 hover:text-[#D8B76A]"}`}>
              <Icon icon="lucide:square" className="h-4 w-4" />Plain card, no background
            </button>
          </div>
        </div>
      </section>

      <div className="space-y-12">
        {/* AI Invitation Background Generator */}
        <div className="space-y-4" id="ai-backgrounds">
          <div className="border-b border-white/5 pb-2">
            <h3 className="text-sm font-semibold uppercase tracking-widest text-[#D8B76A] flex items-center gap-2">
              <Icon icon="lucide:sparkles" className="w-4 h-4 text-[#D8B76A] shrink-0 animate-pulse" /> AI Generated Backgrounds
              <span className="text-[9px] lowercase font-normal tracking-wide text-white/40">
                (Plus & Pro feature — unique to your wedding)
              </span>
            </h3>
          </div>
          <AiBackgroundGenerator />
        </div>
      </div>

      {/* Spacer to prevent floating action bar from blocking content */}
      <div className="h-10 w-full" />

      {/* Floating Save/Cancel changes bar */}
      {hasUnsavedChanges && (
        <div className="template-save-bar fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-[#0D1220]/95 backdrop-blur-md border border-[#D8B76A]/40 px-5 py-4 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-4 shadow-[0_20px_50px_rgba(0,0,0,0.8)] w-[92%] max-w-xl animate-fade-in border-l-4 border-l-[#D8B76A]">
          <div className="text-center sm:text-left">
            <p className="text-xs font-semibold text-white">Unsaved template customizations</p>
            <p className="text-[10px] text-white/50 mt-0.5">Click save to apply your selection to your invitation card.</p>
          </div>
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <button
              type="button"
              onClick={handleCancelChanges}
              disabled={isSubmitting}
              className="flex-1 sm:flex-none px-4 py-2 rounded-xl text-xs text-white/60 bg-white/5 hover:bg-white/10 transition cursor-pointer"
            >
              Discard
            </button>
            <button
              type="button"
              onClick={handleSaveChanges}
              disabled={isSubmitting}
              className="flex-1 sm:flex-none px-5 py-2.5 rounded-xl text-xs font-bold bg-[#D8B76A] hover:bg-[#D8B76A]/90 text-[#070A13] transition cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap min-w-30"
            >
              {isSubmitting ? (
                <>
                  <Icon icon="lucide:loader-2" className="animate-spin text-sm" />
                  <span>Saving...</span>
                </>
              ) : (
                "Save Changes"
              )}
            </button>
          </div>
        </div>
      )}

    </div>
  );
};

const AdminTemplatesPage = () => {
  return (
    <SettingsProvider>
      <AdminTemplatesPageContent />
    </SettingsProvider>
  );
};

export default AdminTemplatesPage;
