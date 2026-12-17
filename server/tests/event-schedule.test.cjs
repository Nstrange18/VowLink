const { parseSchedule, schedulePublic, scheduleForOrganizer } = require("../utils/eventContent");
const item = (title, startTime, endTime, extra = {}) => ({ title, startTime, ...(endTime ? { endTime } : {}), ...extra });

test("an end at or before its start is refused unless it is marked as the next day", () => {
  expect(() => parseSchedule([item("Welcome", "14:53", "11:55")])).toThrow('"Welcome" ends before it starts');
  expect(() => parseSchedule([item("Welcome", "14:53", "14:53")])).toThrow("starts and ends at the same time");
  expect(parseSchedule([item("Party", "22:00", "02:00", { endsNextDay: true })])[0]).toMatchObject({ endTime: "02:00", endsNextDay: true });
  expect(() => parseSchedule([item("Party", "20:00", "22:00", { endsNextDay: true })])).toThrow("more than 24 hours");
  expect(() => parseSchedule([item("Late", "01:00", "00:30", { nextDay: true })])).toThrow("ends before it starts");
  expect(() => parseSchedule([item("Late", "01:00", "00:30", { nextDay: true, endsNextDay: true })])).toThrow("already starts after midnight");
  expect(() => parseSchedule([item("Late", "01:00", null, { nextDay: "yes" })])).toThrow("Unexpected schedule fields");
});

test("moments are stored in time order, after-midnight ones last, ties in the given order", () => {
  const saved = parseSchedule([item("After party", "00:30", "02:00", { nextDay: true }), item("Dinner", "19:00"), item("Music", "19:00"), item("Breakfast", "08:00")]);
  expect(saved.map(({ title }) => title)).toEqual(["Breakfast", "Dinner", "Music", "After party"]);
  expect(schedulePublic(saved).map(({ title }) => title)).toEqual(["Breakfast", "Dinner", "Music", "After party"]);
});

test("an older impossible end is hidden from guests, flagged for the organizer and put in time order", () => {
  const stored = [item("Welcome", "14:53", "11:55"), item("Arrival of the Couple", "13:00")];
  expect(schedulePublic(stored).map(({ title, endTime }) => [title, endTime])).toEqual([["Arrival of the Couple", undefined], ["Welcome", undefined]]);
  expect(JSON.stringify(schedulePublic(stored))).not.toContain("endInvalid");
  expect(scheduleForOrganizer(stored)[1]).toMatchObject({ title: "Welcome", endTime: "11:55", endInvalid: true });
});

test("older late-night moments without a day are read as the next day", () => {
  const shown = schedulePublic([item("Party", "22:00", "02:00"), item("After party", "02:00", "04:00")]);
  expect(shown[0]).toMatchObject({ title: "Party", endTime: "02:00", endsNextDay: true });
  expect(shown[1]).toMatchObject({ title: "After party", nextDay: true, endTime: "04:00" });
  // Deliberately saved in the small hours of the event day: stays first.
  expect(schedulePublic(parseSchedule([item("Party", "22:00"), item("Vigil", "01:00")])).map(({ title, nextDay }) => [title, nextDay])).toEqual([["Vigil", undefined], ["Party", undefined]]);
});
