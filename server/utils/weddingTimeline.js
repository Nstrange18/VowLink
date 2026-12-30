// The original wedding timeline (December 2026) uses the event schedule's rules
// (utils/eventContent.js parseSchedule): a valid start time, an optional end time that is
// after the start, items after midnight (nextDay) or running past midnight (endsNextDay),
// and chronological order. The wedding keeps its own shape: "time" and its icon.
// Saved timelines are only checked when the couple changes them, so a timeline saved
// before these rules never blocks saving other settings.
const { parseSchedule } = require("./eventContent");
const ICON = /^[a-z0-9-]{1,30}(?::[a-z0-9-]{1,40})?$/i;
const fail = (message) => Object.assign(new Error(message), { status: 400 });

const comparable = (items = []) => JSON.stringify((items || []).map((item) => ({ time: item.time, title: item.title, description: item.description || "", icon: item.icon || "ring",
  endTime: item.endTime || "", nextDay: Boolean(item.nextDay), endsNextDay: Boolean(item.endsNextDay) })));

function parseWeddingTimeline(items, current = []) {
  if (!Array.isArray(items)) throw fail("Check the timeline.");
  if (comparable(items) === comparable(current)) return null; // unchanged: keep exactly as saved
  if (items.length > 20) throw fail("A timeline supports up to 20 moments.");
  const icons = [];
  const shaped = items.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item) || Object.keys(item).some((key) => !["time", "title", "description", "icon", "endTime", "nextDay", "endsNextDay", "_id"].includes(key))) throw fail("Check the timeline.");
    const icon = item.icon === undefined || item.icon === "" ? "ring" : item.icon;
    if (typeof icon !== "string" || !ICON.test(icon)) throw fail("Check the timeline icons.");
    icons.push(icon);
    return { title: item.title, startTime: item.time, endTime: item.endTime, ...(item.nextDay !== undefined ? { nextDay: item.nextDay } : {}),
      ...(item.endsNextDay !== undefined ? { endsNextDay: item.endsNextDay } : {}), description: item.description ?? "" };
  });
  // parseSchedule sorts by start time; carry each icon with its moment.
  const withIcons = shaped.map((item, index) => ({ ...item, _icon: icons[index] }));
  const sorted = parseSchedule(withIcons.map(({ _icon, ...item }) => item));
  const used = new Set();
  return sorted.map((item) => {
    const index = withIcons.findIndex((source, position) => !used.has(position) && source.title?.trim() === item.title && source.startTime === item.startTime && Boolean(source.nextDay) === Boolean(item.nextDay));
    used.add(index);
    return { time: item.startTime, title: item.title, description: item.description || "", icon: withIcons[index]?._icon || "ring",
      ...(item.endTime ? { endTime: item.endTime } : {}), ...(item.nextDay ? { nextDay: true } : {}), ...(item.endsNextDay ? { endsNextDay: true } : {}) };
  });
}

module.exports = { parseWeddingTimeline };
