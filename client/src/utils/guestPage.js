// Guest page options on the original wedding invitation (December 2026). The server stores
// only what a couple chose (User.guestPage); anything unset keeps the page as it was, so
// published invitations never change on their own:
// - Classic ("free") kept default ornament colours, venue text without the map picker and the
//   "Powered by VowLink" card mark; Plus, Pro and unpaid previews kept colours and maps, no mark.
// - Choosing an option in Settings adopts it: colours and maps are open on every plan, and the
//   subtle "Made with VowLink" footer can be hidden on any paid plan.
export const PAID_TIERS = ["free", "plus", "pro"];

export function guestPageOf(user = {}) {
  const saved = user?.guestPage || {};
  const classic = user?.tier === "free";
  const paid = PAID_TIERS.includes(user?.tier);
  const footer = saved.footer === "hidden" ? "hidden" : saved.footer === "shown" ? "footer" : classic ? "legacy-mark" : "none";
  return {
    colours: saved.colours ?? !classic,
    directions: saved.directions ?? !classic,
    // "footer": the subtle Made with VowLink line; "legacy-mark": the old card mark (Classic, unchanged);
    // "none": Plus and Pro as they always were; "hidden": the organizer hid it.
    footer,
    canHideFooter: paid,
    chosen: { colours: saved.colours, directions: saved.directions, footer: saved.footer },
  };
}
