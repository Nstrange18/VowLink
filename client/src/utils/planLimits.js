export const PLAN_LABELS = {
  unpaid: "Trial",
  free: "Classic",
  plus: "Plus",
  pro: "Pro",
};

export const INVITATION_LIMITS = {
  unpaid: 0,
  free: 1,
  plus: 100,
  pro: 500,
};

// People each plan includes, counting party sizes (the same numbers as events).
export const PEOPLE_LIMITS = {
  unpaid: 0,
  free: 20,
  plus: 100,
  pro: 500,
};

const partySize = (invitation, plusOnePolicy) => {
  const base = Number(invitation?.allowedGuests) || 1;
  return plusOnePolicy === "plus_one_allowed" ? Math.min(base + 1, 10) : base;
};

// Mirrors server/utils/legacyPlanLimits.js. Weddings on the original rule keep whichever
// allowance is bigger: their invitation-link limit, or the people limit (decision D3).
// Accounts stamped "people" (first plan bought after unified limits launch) count people only.
export const getInvitationAllowance = (user = {}, invitations = []) => {
  const tier = user.tier || "unpaid";
  const links = invitations.length;
  const people = invitations.reduce((sum, item) => sum + partySize(item, user.plusOnePolicy), 0);
  const linkLimit = INVITATION_LIMITS[tier] ?? 0;
  const peopleLimit = PEOPLE_LIMITS[tier] ?? 0;
  const peopleOnly = user.planLimitModel === "people";
  const linksFull = !peopleOnly && links >= linkLimit;
  const linksOver = !peopleOnly && links > linkLimit;
  const atLimit = linkLimit > 0 && (peopleOnly ? people >= peopleLimit : linksFull && people >= peopleLimit);
  const overLimit = linkLimit > 0 && (peopleOnly ? people > peopleLimit : linksOver && people > peopleLimit);
  // Show whichever allowance the couple is using: one big link, or guests over several links.
  const byLinks = !peopleOnly && links <= linkLimit && people > peopleLimit;
  const used = byLinks ? links : people;
  const limit = byLinks ? linkLimit : peopleLimit;
  const unit = byLinks ? (linkLimit === 1 ? "invitation link" : "invitations") : "guests";
  return { links, people, used, limit, unit, atLimit, overLimit, percent: limit > 0 ? Math.min((used / limit) * 100, 100) : 0 };
};

export const describeAllowance = (tier = "unpaid") =>
  tier === "free"
    ? "Classic allows 1 invitation link, or up to 20 guests across several links."
    : `${getPlanLabel(tier)} allows up to ${PEOPLE_LIMITS[tier] ?? 0} guests.`;

export const getPlanLabel = (tier = "unpaid") => PLAN_LABELS[tier] || "Trial";

export const getInvitationLimit = (tier = "unpaid") =>
  INVITATION_LIMITS[tier] ?? INVITATION_LIMITS.unpaid;

// CSV import and export are on every paid plan (20 Dec 2026); capacity is checked on the server.
export const canBulkImport = (tier = "unpaid") => ["free", "plus", "pro"].includes(tier);
export const canExportGuests = canBulkImport;

export const canUseGuestCheckIn = (tier = "unpaid") => ["plus", "pro"].includes(tier);

export const canUseStaffMode = (tier = "unpaid") => tier === "pro";
