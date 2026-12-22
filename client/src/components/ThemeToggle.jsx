import UiGlyph from "../pages/events/UiGlyph";

const ThemeToggle = ({ theme, onToggle }) => {
  const isLight = theme === "light";

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={isLight}
      aria-label={`Switch to ${isLight ? "dark" : "light"} theme`}
      className="fixed right-3 top-3 z-[60] inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border border-[#D8B76A]/30 bg-[#0D1220]/90 px-2.5 text-xs font-semibold text-white shadow-lg backdrop-blur transition hover:border-[#D8B76A]/60 sm:right-4 sm:top-4 sm:gap-2 sm:px-3 max-[420px]:gap-0 max-[420px]:px-0 max-[420px]:text-[0px] light-theme-toggle"
    >
      {/* Inline icon: shows the theme it switches to, and never depends on a CDN. */}
      <span
        aria-hidden="true"
        className={`flex h-6 w-6 items-center justify-center rounded-full ${
          isLight ? "bg-[#070A13] text-white" : "bg-[#D8B76A] text-[#070A13]"
        }`}
      >
        <UiGlyph name={isLight ? "moon" : "sun"} className="h-3.5 w-3.5" />
      </span>
      {isLight ? "Dark" : "Light"}
    </button>
  );
};

export default ThemeToggle;
