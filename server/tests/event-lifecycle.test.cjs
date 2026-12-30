const L = require("../utils/eventLifecycle");

const DAY = 24 * 60 * 60 * 1000;
const event = (over = {}) => ({ dataSource: "workspace", setupState: "ready", shared: { eventDate: "2031-05-01", timezone: "Africa/Lagos" }, invitationSettings: { published: true }, ...over });

describe("event lifecycle rules (Milestone 6)", () => {
  test("an event day ends at midnight in its own timezone", () => {
    expect(L.endOfEventDay("2031-05-01", "Africa/Lagos").toISOString()).toBe("2031-05-01T23:00:00.000Z");
    expect(L.endOfEventDay("2031-05-01", "America/New_York").toISOString()).toBe("2031-05-02T04:00:00.000Z");
    expect(L.endOfEventDay("2031-05-01", "Not/AZone").toISOString()).toBe("2031-05-01T23:00:00.000Z");
    expect(L.endOfEventDay("bad", "Africa/Lagos")).toBeNull();
  });
  test("states follow the facts, not a stored label", () => {
    const before = new Date("2031-04-30T12:00:00Z");
    const after = new Date("2031-05-03T12:00:00Z");
    expect(L.stateOf(event(), before)).toBe("published");
    expect(L.stateOf(event(), after)).toBe("completed");
    expect(L.stateOf(event({ invitationSettings: { published: false } }), before)).toBe("draft");
    expect(L.stateOf(event({ setupState: "draft" }), after)).toBe("draft");
    expect(L.stateOf(event({ lifecycle: { status: "postponed", dateToBeAnnounced: true } }), after)).toBe("postponed");
    expect(L.stateOf(event({ lifecycle: { status: "cancelled", cancelledAt: before } }), before)).toBe("cancelled");
    expect(L.stateOf(event({ lifecycle: { archivedAt: after } }), after)).toBe("archived");
    expect(L.stateOf({ dataSource: "legacy_user" }, after)).toBe("original_wedding");
  });
  test("retention dates count from the end, the cancellation, or a restore", () => {
    const d = L.retentionDates(event());
    const end = L.endOfEventDay("2031-05-01", "Africa/Lagos").getTime();
    expect(d.archiveAt.getTime()).toBe(end + 30 * DAY);
    expect(d.guestDataAt.getTime()).toBe(end + 90 * DAY);
    expect(d.mediaAt.getTime()).toBe(end + 180 * DAY);
    const cancelledAt = new Date("2031-03-01T10:00:00Z");
    expect(L.retentionDates(event({ lifecycle: { status: "cancelled", cancelledAt } })).archiveAt.getTime()).toBe(cancelledAt.getTime() + 30 * DAY);
    expect(L.retentionDates(event({ lifecycle: { status: "postponed", dateToBeAnnounced: true } })).archiveAt).toBeNull();
    const restoredAt = new Date(end + 60 * DAY);
    expect(L.retentionDates(event({ lifecycle: { restoredAt } })).archiveAt.getTime()).toBe(restoredAt.getTime() + 30 * DAY);
    expect(L.retentionDates({ dataSource: "legacy_user" }).archiveAt).toBeNull();
  });
  test("guests can reply only while the event is live or postponed", () => {
    const later = new Date("2031-05-03T12:00:00Z");
    expect(L.guestAccess(event(), new Date("2031-04-01")).rsvp).toBe(true);
    expect(L.guestAccess(event(), later)).toMatchObject({ open: true, rsvp: false, reason: "ended" });
    expect(L.guestAccess(event({ lifecycle: { status: "cancelled", cancelledAt: later } }), later)).toMatchObject({ open: true, rsvp: false, reason: "cancelled" });
    expect(L.guestAccess(event({ lifecycle: { archivedAt: later } }), later)).toMatchObject({ open: false, rsvp: false });
  });
  test("irreversible cleanup is off by default and always off in production", () => {
    const saved = { env: process.env.NODE_ENV, flag: process.env.ALLOW_RETENTION_DELETION, jobs: process.env.EVENT_LIFECYCLE_JOBS };
    try {
      delete process.env.ALLOW_RETENTION_DELETION; expect(L.retentionDeletionAllowed()).toBe(false);
      process.env.ALLOW_RETENTION_DELETION = "true"; process.env.NODE_ENV = "development"; expect(L.retentionDeletionAllowed()).toBe(true);
      process.env.NODE_ENV = "production"; expect(L.retentionDeletionAllowed()).toBe(false);
      delete process.env.EVENT_LIFECYCLE_JOBS; expect(L.lifecycleJobMode()).toBe("off");
      process.env.EVENT_LIFECYCLE_JOBS = "delete_everything"; expect(L.lifecycleJobMode()).toBe("off");
      process.env.EVENT_LIFECYCLE_JOBS = "dry_run"; expect(L.lifecycleJobMode()).toBe("dry_run");
    } finally {
      process.env.NODE_ENV = saved.env;
      if (saved.flag === undefined) delete process.env.ALLOW_RETENTION_DELETION; else process.env.ALLOW_RETENTION_DELETION = saved.flag;
      if (saved.jobs === undefined) delete process.env.EVENT_LIFECYCLE_JOBS; else process.env.EVENT_LIFECYCLE_JOBS = saved.jobs;
    }
  });
});
