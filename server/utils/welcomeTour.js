// One-time welcome for people who already had an account when the new VowLink launched.
// Stays hidden until WELCOME_TOUR_LAUNCH_AT holds the launch time (ISO, with a timezone).
const launchAt = (value = process.env.WELCOME_TOUR_LAUNCH_AT) => {
  const text = String(value || "").trim();
  // A bare date or a time without a zone would mean a different moment on each server.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/i.test(text)) return null;
  const time = Date.parse(text);
  return Number.isFinite(time) ? time : null;
};
// Accounts from before timestamps were kept have no createdAt; their id still records it.
const createdTime = (user) => new Date(user.createdAt || user._id.getTimestamp()).getTime();
// available: may replay the tour. show: has not answered the welcome yet.
function welcomeState(user, hasSomething, now = Date.now()) {
  const launch = launchAt();
  const available = launch !== null && now >= launch && createdTime(user) < launch && hasSomething;
  return { available, show: available && !user.welcomeSeenAt };
}
module.exports = { launchAt, welcomeState };
