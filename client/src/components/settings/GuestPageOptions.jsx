// Guest page options on the original dashboard: ornament colours, maps and directions, and the
// "Made with VowLink" footer. Colours and maps are open on every plan; the footer can be hidden on
// any paid plan. Nothing changes for guests until the couple saves (utils/guestPage.js).
import { Icon } from "@iconify/react";
import { useSettings } from "../../context/SettingsContext";

function Option({ icon, title, note, checked, disabled, onChange }) {
  return (
    <label className={`flex items-start gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4 transition ${disabled ? "opacity-60" : "cursor-pointer hover:border-[#D8B76A]/40"}`}>
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#D8B76A]/10 text-[#D8B76A]"><Icon icon={icon} className="h-4 w-4" aria-hidden="true" /></span>
      <span className="min-w-0 flex-1">
        <strong className="block text-sm font-semibold text-white">{title}</strong>
        <small className="mt-1 block text-xs leading-relaxed text-white/55">{note}</small>
      </span>
      <input type="checkbox" role="switch" className="mt-1 h-5 w-9 shrink-0 cursor-pointer accent-[#D8B76A]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-label={title} />
    </label>
  );
}

export default function GuestPageOptions() {
  const { guestPage, setGuestPageChoice } = useSettings();
  const set = (values) => setGuestPageChoice((was) => ({ ...was, ...values }));
  const footerOn = guestPage.footer === "footer" || guestPage.footer === "legacy-mark";
  return (
    <section className="rounded-2xl border border-[#D8B76A]/20 bg-[#111827] p-4 sm:p-6" aria-labelledby="guest-page-options">
      <h3 id="guest-page-options" className="flex items-center gap-2 text-sm font-semibold uppercase tracking-widest text-[#D8B76A]">
        <Icon icon="lucide:sparkles" className="h-4 w-4" aria-hidden="true" />Guest page
      </h3>
      <p className="mt-2 text-xs leading-relaxed text-white/55">Open on every plan. Guests see changes after you save.</p>
      <div className="mt-4 grid gap-3">
        <Option icon="lucide:flower-2" title="Use my colours on the ornaments" note="Flowers, leaves, lines and the envelope take your wedding colours instead of the default gold and sage."
          checked={guestPage.colours} onChange={(colours) => set({ colours })} />
        <Option icon="lucide:map-pinned" title="Maps and directions" note="Guests can tap the venue and reception to open Google Maps, Apple Maps or Waze."
          checked={guestPage.directions} onChange={(directions) => set({ directions })} />
        <Option icon="lucide:badge-check" title="Show “Made with VowLink”"
          note={guestPage.canHideFooter ? "A small, quiet line at the foot of the page. Your plan lets you hide it." : "A small, quiet line at the foot of the page. Any paid plan lets you hide it."}
          checked={footerOn} disabled={!guestPage.canHideFooter && footerOn} onChange={(on) => set({ footer: on ? "shown" : "hidden" })} />
      </div>
    </section>
  );
}
