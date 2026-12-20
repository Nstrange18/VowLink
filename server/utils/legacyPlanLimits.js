// Plan limits for original wedding accounts (decision D3, 19 Dec 2026).
// Plans bought before unified limits launch keep the original rule: Classic 1 invitation
// link, Plus 100, Pro 500, with RSVPs counted per link, or the people limit when that is
// bigger for them (whichever is bigger, D3). An account whose first plan is
// bought on or after the launch date counts people instead, the same as every event:
// Classic 20, Plus 100, Pro 500 people, including each link's party size.
// The launch date is UNIFIED_PLAN_LIMITS_FROM (an ISO date). Unset means not launched:
// every account keeps the original rule. Nothing here changes a stored record by itself;
// the model is stamped on an account only when its first plan payment is applied.
const LINK_LIMITS = Object.freeze({ free: 1, plus: 100, pro: 500 });
const PEOPLE_LIMITS = Object.freeze({ free: 20, plus: 100, pro: 500 });
const PLAN_LABEL = Object.freeze({ free: "Classic", plus: "Plus", pro: "Pro" });

function unifiedLimitsFrom(env = process.env) {
  const value = Date.parse(env.UNIFIED_PLAN_LIMITS_FROM || "");
  return Number.isFinite(value) ? new Date(value) : null;
}
// The model a first plan bought at `paidAt` should carry, or undefined for the original rule.
function modelForFirstPurchase(paidAt, env = process.env) {
  const from = unifiedLimitsFrom(env);
  return from && new Date(paidAt).getTime() >= from.getTime() ? "people" : undefined;
}
const usesPeople = (user) => user?.planLimitModel === "people";
const partySize = (invitation, plusOnePolicy) => {
  const base = Number(invitation.allowedGuests) || 1;
  return plusOnePolicy === "plus_one_allowed" ? Math.min(base + 1, 10) : base;
};

// Can `adding` more invitations (each with its party size) be created? Returns null when
// allowed, or the message to show. existing: the account's invitations (allowedGuests only).
function checkNewInvitations(user, existing, adding) {
  const tier = user.tier;
  if (!LINK_LIMITS[tier]) return "Choose a plan to activate your wedding workspace before creating live invitations.";
  if (usesPeople(user)) {
    const people = existing.reduce((sum, item) => sum + partySize(item, user.plusOnePolicy), 0);
    const more = adding.reduce((sum, item) => sum + partySize(item, user.plusOnePolicy), 0);
    if (people + more > PEOPLE_LIMITS[tier]) {
      return `Your ${PLAN_LABEL[tier]} plan includes ${PEOPLE_LIMITS[tier]} guests (people, including party sizes). You have invited ${people}; this would add ${more}.${tier === "pro" ? "" : " Upgrade to invite more."}`;
    }
    return null;
  }
  // Accounts on the original rule keep whichever allowance is bigger (D3, approved 19 Dec 2026):
  // their original link limit, or the people limit every new plan uses. So nobody loses
  // anything, and a Classic couple can also spread up to 20 guests over several links.
  const people = existing.reduce((sum, item) => sum + partySize(item, user.plusOnePolicy), 0)
    + adding.reduce((sum, item) => sum + partySize(item, user.plusOnePolicy), 0);
  if (existing.length + adding.length > LINK_LIMITS[tier] && people > PEOPLE_LIMITS[tier]) {
    if (tier === "free") return "Your Classic plan includes 1 invitation link, or up to 20 guests across several links. Please upgrade to Plus or Pro to invite more.";
    return adding.length > 1
      ? `Creating ${adding.length} invitations will exceed your ${PLAN_LABEL[tier]} plan limit of ${LINK_LIMITS[tier]}. Current total: ${existing.length}.`
      : `You have reached the maximum limit of ${LINK_LIMITS[tier]} invitations for the ${PLAN_LABEL[tier]} plan.${tier === "plus" ? " Please upgrade to Pro for more invitations." : ""}`;
  }
  return null;
}

// Changing one invitation's party size. Only people-counted accounts are limited by it.
function checkPartyChange(user, existing, invitationId, allowedGuests) {
  if (!usesPeople(user) || !PEOPLE_LIMITS[user.tier]) return null;
  const others = existing.filter((item) => String(item._id) !== String(invitationId));
  return checkNewInvitations(user, others, [{ allowedGuests }]);
}

// RSVPs: the original rule caps replies per link; people-counted plans are already capped
// when invitations are created, so replies are never refused for count.
const rsvpLimit = (user) => (usesPeople(user) ? null : { free: 20, plus: 100, pro: 500 }[user.tier] ?? null);

module.exports = { LINK_LIMITS, PEOPLE_LIMITS, unifiedLimitsFrom, modelForFirstPurchase, usesPeople, partySize, checkNewInvitations, checkPartyChange, rsvpLimit };
