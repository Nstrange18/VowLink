import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Icon } from "@iconify/react";
import { toast } from "../utils/toast";
import api from "../utils/api";
import CheckInSuccessToast from "../components/CheckInSuccessToast";
import useQrScanner from "../utils/useQrScanner";

const getAccessKey = (eventId) => `vowlink_checkin_access_${eventId}`;

const getPortalHomeTarget = () => {
  if (typeof window === "undefined") return { to: "/", label: "Home" };

  const token = localStorage.getItem("token");
  const storedUser = localStorage.getItem("user");
  if (!token || !storedUser) return { to: "/", label: "Home" };

  try {
    const user = JSON.parse(storedUser);
    if (user?.role === "admin") {
      return { to: "/super-admin/dashboard", label: "Admin portal" };
    }
    return { to: "/admin/dashboard", label: "Back to portal" };
  } catch {
    return { to: "/admin/dashboard", label: "Back to portal" };
  }
};

const extractCheckInToken = (value) => {
  const trimmed = String(value || "").trim();
  if (!trimmed) return "";
  const match = trimmed.match(/\/check-in\/([^/?#]+)/);
  return match?.[1] || trimmed;
};

const formatDateTime = (value) => {
  if (!value) return "";
  return new Intl.DateTimeFormat("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
};

const CheckInStaffPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialEventId = searchParams.get("event") || "";
  const initialCheckInToken = searchParams.get("token") || "";
  const [eventId, setEventId] = useState(initialEventId);
  const [accessToken, setAccessToken] = useState(() => (initialEventId ? sessionStorage.getItem(getAccessKey(initialEventId)) || "" : ""));
  const [unlockLink, setUnlockLink] = useState(initialCheckInToken);
  // Plus: the PIN unlocks scanning; finding guests by name on this page is Pro.
  const [canSearch, setCanSearch] = useState(() => !initialEventId || sessionStorage.getItem(`${getAccessKey(initialEventId)}:search`) !== "false");
  const [pin, setPin] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("not_checked_in");
  const [guests, setGuests] = useState([]);
  const [loading, setLoading] = useState(false);
  const [checkingId, setCheckingId] = useState("");
  const [scanNote, setScanNote] = useState("");
  const [scanChecking, setScanChecking] = useState(false);
  const [undoGuest, setUndoGuest] = useState(null);
  const videoRef = useRef(null);

  const isUnlocked = Boolean(eventId && accessToken);
  const homeTarget = useMemo(() => getPortalHomeTarget(), []);

  useEffect(() => {
    const nextEventId = searchParams.get("event") || "";
    const nextToken = searchParams.get("token") || "";
    const nextAccessToken = nextEventId ? sessionStorage.getItem(getAccessKey(nextEventId)) || "" : "";

    setEventId(nextEventId);
    setAccessToken(nextAccessToken);
    if (!nextAccessToken && nextToken) {
      setUnlockLink(nextToken);
    }
  }, [searchParams]);

  const searchGuests = useCallback(async () => {
    if (!eventId || !accessToken || !canSearch) return;
    setLoading(true);
    try {
      const res = await api.post("/invitations/check-in/staff/search", {
        eventId,
        accessToken,
        query,
        status,
      });
      setGuests(res.data?.invitations || []);
    } catch (err) {
      if (err.response?.data?.code === "USHER_SEARCH_PRO") {
        sessionStorage.setItem(`${getAccessKey(eventId)}:search`, "false");
        setCanSearch(false);
        setGuests([]);
        return;
      }
      toast.error(err.response?.data?.message || "Unable to search guests.");
      setGuests([]);
    } finally {
      setLoading(false);
    }
  }, [accessToken, eventId, query, status, canSearch]);

  useEffect(() => {
    if (isUnlocked) searchGuests();
  }, [isUnlocked, searchGuests]);


  const handleUnlock = async () => {
    const token = extractCheckInToken(unlockLink);
    const normalizedPin = pin.trim();

    if (!token) {
      toast.info("Paste a guest check-in link or token first.");
      return;
    }
    if (!/^\d{4,8}$/.test(normalizedPin)) {
      toast.info("Enter the 4 to 8 digit event PIN.");
      return;
    }

    setUnlocking(true);
    try {
      const preview = await api.get(`/invitations/check-in/${token}`);
      const nextEventId = preview.data?.eventId;
      if (!nextEventId) throw new Error("Missing event ID");

      const accessRes = await api.post(`/invitations/check-in/${token}/access`, { pin: normalizedPin });
      const nextAccessToken = accessRes.data?.accessToken;
      if (!nextAccessToken) throw new Error("Missing access token");

      sessionStorage.setItem(getAccessKey(nextEventId), nextAccessToken);
      sessionStorage.setItem(`${getAccessKey(nextEventId)}:search`, accessRes.data?.search === false ? "false" : "true");
      setCanSearch(accessRes.data?.search !== false);
      setEventId(nextEventId);
      setAccessToken(nextAccessToken);
      setSearchParams({ event: nextEventId });
      setUnlockLink("");
      setPin("");
      toast.success("Usher check-in unlocked for this wedding.");
    } catch (err) {
      toast.error(err.response?.data?.message || "Unable to unlock usher check-in.");
    } finally {
      setUnlocking(false);
    }
  };

  const handleCheckIn = async (guest) => {
    if (!accessToken) return;
    setCheckingId(guest._id);
    try {
      const res = await api.post(`/invitations/check-in/staff/${guest._id}`, { accessToken });
      const updated = res.data?.invitation || { ...guest, checkedIn: true, checkedInAt: new Date().toISOString(), checkedInVia: "pin" };
      setGuests((current) => current.map((item) => (item._id === guest._id ? updated : item)));
      toast.success(<CheckInSuccessToast guest={updated} message={res.data?.message || "Guest checked in."} />);
    } catch (err) {
      toast.error(err.response?.data?.message || "Unable to check in guest.");
    } finally {
      setCheckingId("");
    }
  };

  const handleUndoCheckIn = async (guest) => {
    if (!accessToken || !guest?.checkedIn) return;

    setCheckingId(guest._id);
    try {
      const res = await api.patch(`/invitations/check-in/staff/${guest._id}/undo`, { accessToken });
      const updated = res.data?.invitation || { ...guest, checkedIn: false, checkedInAt: undefined, checkedInVia: "unknown" };
      setGuests((current) => current.map((item) => (item._id === guest._id ? updated : item)));
      toast.success(res.data?.message || "Guest check-in undone.");
      setUndoGuest(null);
    } catch (err) {
      toast.error(err.response?.data?.message || "Unable to undo check-in.");
    } finally {
      setCheckingId("");
    }
  };

  const handleScannedToken = useCallback(async (token) => {
    if (!token || !accessToken || scanChecking) return;

    setScanChecking(true);
    setScanNote("Checking guest...");
    try {
      const res = await api.post(`/invitations/check-in/${token}`, { accessToken });
      const updated = res.data?.invitation;
      if (updated?._id) {
        setGuests((current) => {
          const exists = current.some((item) => item._id === updated._id);
          if (!exists) return current;
          return current.map((item) => (item._id === updated._id ? updated : item));
        });
      }
      toast.success(<CheckInSuccessToast guest={updated} message={res.data?.message || "Guest checked in."} />);
      setScanNote(updated?.guestName ? `${updated.guestName} checked in. Table: ${updated.tableName || "No table assigned"}. Guests: ${updated.partySize || updated.allowedGuests || 1}.` : "Guest checked in. Scan the next QR.");
      searchGuests();
    } catch (err) {
      const message = err.response?.data?.message || "Unable to check in this QR code.";
      toast.error(message);
      setScanNote(message);
    } finally {
      setScanChecking(false);
    }
  }, [accessToken, scanChecking, searchGuests]);

  // Shared camera scanner: BarcodeDetector where supported, jsQR elsewhere (iPhone Safari).
  const scanner = useQrScanner((raw) => handleScannedToken(extractCheckInToken(raw)), { videoRef });
  const scannerOpen = scanner.state !== "idle";
  const scannerStarting = scanner.state === "starting";
  const startScanner = () => { if (accessToken) { setScanNote(""); scanner.start(); } };
  const stopScanner = scanner.stop;
  const scannerMessage = scanNote || scanner.message;

  const summary = useMemo(() => {
    const checked = guests.filter((guest) => guest.checkedIn).length;
    return { checked, total: guests.length };
  }, [guests]);

  return (
    <main className="min-h-screen bg-[#070A13] px-4 py-8 text-white">
      {undoGuest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl border border-[#D8B76A]/25 bg-[#0D1220] p-6 shadow-2xl">
            <div className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-red-300/20 bg-red-500/10 text-red-200">
                <Icon icon="lucide:rotate-ccw" className="h-5 w-5" />
              </span>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-[#D8B76A]">Undo check-in</p>
                <h2 className="mt-2 font-serif text-2xl">Undo {undoGuest.guestName}?</h2>
                <p className="mt-2 text-sm leading-relaxed text-white/55">
                  This will mark the guest as not checked in again. Their RSVP will stay unchanged, and the undo will be saved in the check-in history.
                </p>
              </div>
            </div>
            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setUndoGuest(null)}
                disabled={checkingId === undoGuest._id}
                className="inline-flex items-center justify-center rounded-full border border-white/10 bg-white/5 px-5 py-3 text-xs font-bold uppercase tracking-wider text-white/65 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleUndoCheckIn(undoGuest)}
                disabled={checkingId === undoGuest._id}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-red-500 px-5 py-3 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-red-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Icon icon={checkingId === undoGuest._id ? "lucide:loader-2" : "lucide:rotate-ccw"} className={`h-4 w-4 ${checkingId === undoGuest._id ? "animate-spin" : ""}`} />
                {checkingId === undoGuest._id ? "Undoing..." : "Undo check-in"}
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="mx-auto max-w-4xl">
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.35em] text-[#D8B76A]">VowLink usher check-in</p>
            <h1 className="mt-2 font-serif text-3xl sm:text-4xl">Entrance Check-in</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/50">
              Unlock this device with the event PIN, then scan guests' entry passes. On Pro you can also search guests by name, phone, invite slug or category.
            </p>
          </div>
          <Link to={homeTarget.to} className="inline-flex items-center justify-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white/65 transition hover:bg-white/10 hover:text-white">
            <Icon icon={homeTarget.to === "/" ? "lucide:home" : "lucide:layout-dashboard"} className="h-4 w-4" />
            {homeTarget.label}
          </Link>
        </div>

        {!isUnlocked ? (
          <section className="rounded-3xl border border-[#D8B76A]/20 bg-[#0D1220] p-5 shadow-2xl sm:p-7">
            <div className="mb-5 flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#D8B76A]/25 bg-[#D8B76A]/10 text-[#D8B76A]">
                <Icon icon="lucide:key-round" className="h-5 w-5" />
              </span>
              <div>
                <h2 className="font-serif text-2xl">Unlock usher check-in</h2>
                <p className="mt-1 text-xs leading-relaxed text-white/50">
                  Paste any guest check-in QR link for this wedding, then enter the event PIN from the couple.
                </p>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
              <input
                value={unlockLink}
                onChange={(event) => setUnlockLink(event.target.value)}
                placeholder="Paste /check-in/... link or token"
                className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-[#D8B76A]/60"
              />
              <input
                type="password"
                inputMode="numeric"
                value={pin}
                onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 8))}
                placeholder="PIN"
                className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-center font-mono text-lg tracking-[0.35em] text-white outline-none transition placeholder:text-xs placeholder:tracking-wider placeholder:text-white/25 focus:border-[#D8B76A]/60"
              />
            </div>
            <button
              type="button"
              onClick={handleUnlock}
              disabled={unlocking}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#D8B76A] px-5 py-3 text-xs font-bold uppercase tracking-widest text-[#070A13] transition hover:bg-[#F2D894] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
            >
              <Icon icon={unlocking ? "lucide:loader-2" : "lucide:unlock"} className={`h-4 w-4 ${unlocking ? "animate-spin" : ""}`} />
              {unlocking ? "Unlocking..." : "Unlock"}
            </button>
          </section>
        ) : (
          <>
            <section className="mb-5 rounded-3xl border border-emerald-400/20 bg-emerald-400/10 p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-emerald-300">Access Active</p>
                  <h2 className="mt-1 font-serif text-2xl">{summary.checked} / {summary.total} shown guests checked in</h2>
                  <p className="mt-1 text-xs text-white/45">This device can check in guests for this wedding until the temporary session expires.</p>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    onClick={scannerOpen ? stopScanner : startScanner}
                    disabled={scannerStarting}
                    className="inline-flex items-center justify-center gap-2 rounded-full bg-[#D8B76A] px-4 py-2.5 text-[10px] font-bold uppercase tracking-wider text-[#070A13] transition hover:bg-[#F2D894] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <Icon icon={scannerStarting ? "lucide:loader-2" : scannerOpen ? "lucide:x" : "lucide:scan-qr-code"} className={`h-3.5 w-3.5 ${scannerStarting ? "animate-spin" : ""}`} />
                    {scannerStarting ? "Starting..." : scannerOpen ? "Close Scanner" : "Scan Next QR"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      stopScanner();
                      sessionStorage.removeItem(getAccessKey(eventId));
                      setAccessToken("");
                      setGuests([]);
                      toast.info("Usher check-in locked on this device.");
                    }}
                    className="inline-flex items-center justify-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2.5 text-[10px] font-bold uppercase tracking-wider text-white/70 transition hover:bg-white/10"
                  >
                    <Icon icon="lucide:lock" className="h-3.5 w-3.5" />
                    Lock Device
                  </button>
                </div>
              </div>
            </section>

            {scannerOpen && (
              <section className="mb-5 rounded-3xl border border-[#D8B76A]/20 bg-[#0D1220] p-4 shadow-2xl sm:p-5">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-[#D8B76A]">QR Scanner</p>
                    <p className="mt-1 text-xs text-white/45">{scannerMessage}</p>
                  </div>
                  {scanChecking && <Icon icon="lucide:loader-2" className="h-5 w-5 animate-spin text-[#D8B76A]" />}
                </div>
                <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-black">
                  <video
                    ref={videoRef}
                    muted
                    playsInline
                    className="aspect-3/4 w-full object-cover sm:aspect-video"
                  />
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="h-48 w-48 rounded-3xl border-2 border-[#D8B76A] shadow-[0_0_0_999px_rgba(0,0,0,0.35)]" />
                  </div>
                </div>
                <p className="mt-3 text-[11px] leading-relaxed text-white/40">
                  The scanner only works for this unlocked wedding. If camera scanning is unavailable, paste a guest check-in link/token in the search unlock flow or use manual guest search.
                </p>
              </section>
            )}

            {!canSearch ? (
              <p className="rounded-3xl border border-white/10 bg-[#0D1220] p-5 text-sm leading-relaxed text-white/55">
                Use Scan Next QR to check in each guest from their entry pass. Finding guests by name on this page is included in Pro.
              </p>
            ) : (
            <section className="rounded-3xl border border-white/10 bg-[#0D1220] p-4 sm:p-5">
              <div className="grid gap-3 sm:grid-cols-[1fr_180px_120px]">
                <div className="relative">
                  <Icon icon="lucide:search" className="absolute left-4 top-3.5 h-4 w-4 text-white/30" />
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") searchGuests();
                    }}
                    placeholder="Search guest, phone, category..."
                    className="w-full rounded-2xl border border-white/10 bg-white/5 py-3 pl-11 pr-4 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-[#D8B76A]/60"
                  />
                </div>
                <select
                  value={status}
                  onChange={(event) => setStatus(event.target.value)}
                  className="rounded-2xl border border-white/10 bg-[#0D1220] px-4 py-3 text-sm text-white/80 outline-none transition focus:border-[#D8B76A]/60"
                >
                  <option value="not_checked_in">Not checked in</option>
                  <option value="checked_in">Checked in</option>
                  <option value="all">All guests</option>
                </select>
                <button
                  type="button"
                  onClick={searchGuests}
                  disabled={loading}
                  className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#D8B76A] px-4 py-3 text-xs font-bold uppercase tracking-wider text-[#070A13] transition hover:bg-[#F2D894] disabled:opacity-60"
                >
                  <Icon icon={loading ? "lucide:loader-2" : "lucide:search"} className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
                  Search
                </button>
              </div>

              <div className="mt-5 space-y-3">
                {loading ? (
                  <div className="rounded-2xl border border-white/10 bg-white/5 p-6 text-center text-xs uppercase tracking-widest text-white/35">Loading guests...</div>
                ) : guests.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-white/10 p-8 text-center text-sm text-white/40">No guests match this search.</div>
                ) : (
                  guests.map((guest) => (
                    <article key={guest._id} className="rounded-2xl border border-white/10 bg-[#070A13]/70 p-4">
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-serif text-2xl">{guest.guestName}</h3>
                            <span className={`rounded-full border px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider ${guest.checkedIn ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-300" : "border-[#D8B76A]/25 bg-[#D8B76A]/10 text-[#D8B76A]"}`}>
                              {guest.checkedIn ? "Checked In" : "Pending"}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-white/45">
                            {guest.category || "Guest"} · {guest.allowedGuests || 1} guest{guest.allowedGuests === 1 ? "" : "s"} · /invite/{guest.slug}
                          </p>
                          <div className="mt-3 flex flex-wrap gap-2 text-[10px] font-bold uppercase tracking-wider">
                            <span className={`rounded-full border px-2.5 py-1 ${guest.tableName ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-200" : "border-white/10 bg-white/5 text-white/45"}`}>
                              Table: {guest.tableName || "Not assigned"}
                            </span>
                            <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-white/55">
                              Party: {guest.partySize || guest.allowedGuests || 1}
                            </span>
                          </div>
                          {guest.checkedInAt && (
                            <p className="mt-1 text-[11px] text-emerald-300/75">Checked in {formatDateTime(guest.checkedInAt)} via {guest.checkedInVia || "check-in"}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => (guest.checkedIn ? setUndoGuest(guest) : handleCheckIn(guest))}
                          disabled={checkingId === guest._id}
                          className={`inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-[10px] font-bold uppercase tracking-widest transition disabled:cursor-not-allowed disabled:opacity-55 ${
                            guest.checkedIn
                              ? "border border-red-300/25 bg-red-500/10 text-red-200 hover:bg-red-500/15"
                              : "bg-[#D8B76A] text-[#070A13] hover:bg-[#F2D894]"
                          }`}
                        >
                          <Icon icon={checkingId === guest._id ? "lucide:loader-2" : guest.checkedIn ? "lucide:rotate-ccw" : "lucide:badge-check"} className={`h-4 w-4 ${checkingId === guest._id ? "animate-spin" : ""}`} />
                          {checkingId === guest._id ? "Working..." : guest.checkedIn ? "Undo" : "Check In"}
                        </button>
                      </div>
                    </article>
                  ))
                )}
              </div>
            </section>
            )}
          </>
        )}
      </div>
    </main>
  );
};

export default CheckInStaffPage;
