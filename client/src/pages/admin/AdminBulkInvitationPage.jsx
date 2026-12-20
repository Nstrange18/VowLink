import { useState, useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "../../utils/toast";
import api from "../../utils/api";
import { Icon } from "@iconify/react";
import {
  PHONE_COUNTRIES,
  getPhoneCountryByIso,
  normalizeInternationalPhone,
} from "../../utils/phoneNumbers";
import { GUEST_CATEGORIES, normalizeGuestCategory } from "../../utils/guestCategories";
import { canBulkImport, getPlanLabel as tierLabelFor } from "../../utils/planLimits";

// Robust CSV parser supporting quotes and escaped quotes
const parseCSVLine = (line) => {
  const result = [];
  let current = '';
  let inQuotes = false;
  
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++; // skip the escaped quote
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
};

const AdminBulkInvitationPage = () => {
  const navigate = useNavigate();
  const csvInputRef = useRef(null);
  const [inputText, setInputText] = useState("");
  const [defaultGreeting, setDefaultGreeting] = useState("Dear {name},");
  const [defaultMessage, setDefaultMessage] = useState(
    "As we prepare to begin this beautiful new chapter of our lives, it would mean so much to have you there to celebrate with us."
  );
  const [parsedGuests, setParsedGuests] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [defaultPhoneCountryIso, setDefaultPhoneCountryIso] = useState("NG");
  const [user] = useState(JSON.parse(localStorage.getItem("user") || "{}"));

  useEffect(() => {
    if (!canBulkImport(user.tier)) {
      toast.info("Choose a plan to activate your wedding workspace.");
      navigate("/admin/billing");
    }
  }, [user, navigate]);

  // Re-parse input text whenever text, default message or default greeting changes
  useEffect(() => {
    if (!inputText.trim()) {
      setParsedGuests([]);
      return;
    }

    const lines = inputText.split(/\r?\n/);
    if (lines.length === 0) {
      setParsedGuests([]);
      return;
    }

    // Check if the first line is a header row
    const firstLineParts = parseCSVLine(lines[0]);
    const hasHeader = firstLineParts.some(part => 
      /guest\s*name|category|allowed\s*guests|seats|greeting|message|salutation/i.test(part)
    );
    
    const linesToParse = hasHeader ? lines.slice(1) : lines;

    const guestsList = linesToParse
      .map((line) => {
        const trimmed = line.trim();
        if (!trimmed) return null;

        const parts = parseCSVLine(trimmed);
        if (parts.length >= 1) {
          const guestName = parts[0].replace(/^"|"$/g, '').trim();
          if (!guestName) return null;
          
          const rawCategory = (parts[1] || "").replace(/^"|"$/g, '').trim();
          const category = normalizeGuestCategory(rawCategory);
          const allowedGuests = parseInt((parts[2] || "").trim()) || 1;
          const customGreeting = (parts[3] || "").replace(/^"|"$/g, '').trim();
          const customMessage = (parts[4] || "").replace(/^"|"$/g, '').trim();
          const rawPhoneNumber = (parts[5] || "").replace(/^"|"$/g, '').trim();
          const phoneNumber = normalizeInternationalPhone(rawPhoneNumber, getPhoneCountryByIso(defaultPhoneCountryIso));
          const rawGroup = (parts[6] || "").replace(/^"|"$/g, '').trim().toLowerCase();
          const senderGroup = ["bride", "groom", "both", "general"].includes(rawGroup) ? rawGroup : "general";
          
          const greeting = customGreeting || defaultGreeting.replace("{name}", guestName);
          const actualMessage = customMessage || defaultMessage;

          const guestObj = { 
            guestName, 
            category, 
            rawCategory,
            allowedGuests, 
            greeting,
            customMessage: actualMessage,
            phoneNumber,
            senderGroup
          };
          
          return guestObj;
        }
        return null;
      })
      .filter(Boolean);

    setParsedGuests(guestsList);
  }, [inputText, defaultGreeting, defaultMessage, defaultPhoneCountryIso]);

  // The server reviews every row (validation, duplicates, plan capacity) before anything is
  // saved; the same rules as the event CSV import. Only rows marked ready are imported.
  const [review, setReview] = useState(null);
  const [reviewError, setReviewError] = useState("");
  useEffect(() => {
    if (parsedGuests.length === 0) { setReview(null); setReviewError(""); return undefined; }
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const res = await api.post("/invitations/bulk", { guests: parsedGuests, defaultGreeting, defaultCustomMessage: defaultMessage, dryRun: true });
        if (active) { setReview(res.data); setReviewError(""); }
      } catch (err) { if (active) { setReview(null); setReviewError(err.response?.data?.message || "Could not check these rows."); } }
    }, 400);
    return () => { active = false; clearTimeout(timer); };
  }, [parsedGuests, defaultGreeting, defaultMessage]);
  const readyCount = review?.summary?.ready ?? 0;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (parsedGuests.length === 0) {
      toast.warning("Please enter at least one guest name.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await api.post("/invitations/bulk", {
        guests: parsedGuests,
        defaultGreeting,
        defaultCustomMessage: defaultMessage,
      });

      if (res.data.skipped?.length) toast.warning(res.data.message, { description: "Skipped rows were already on your list, repeated, or had a problem." });
      else toast.success(res.data.message || `Successfully imported ${res.data.count} guests!`);
      navigate("/admin/invitations");
    } catch (err) {
      toast.error(err.response?.data?.message || "Bulk import failed. Please verify details.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const loadSampleData = () => {
    const samples = [
      '"Chidera Okonkwo",Friend,2,"Dear Chidera,","Can\'t wait to dance on our wedding night!",09012345678,general',
      '"Engr. Tunde & Family",Family,5,"Dear Uncle Tunde & Family,","We hope to see the whole family there!",2348022222222,bride',
      '"Senator Marcus",VIP,1,"Dear Senator Marcus,","We would be highly honored by your presence.",,groom',
      '"Adama Traore",Colleague,1,"Dear Adama,","Looking forward to celebrating together!",07011111111,both',
      '"Kemi Nelson",Friend,2,"Dear Kemi,","Join us for the best night of our lives!",+2349033333333,general',
    ];
    setInputText(samples.join("\n"));
  };

  const downloadTemplate = () => {
    const headers = "Guest Name,Category,Allowed Guests,Personalized Greeting,Personalized Custom Message,Phone Number,Sender Group\n";
    const rows = [
      '"Chidera Okonkwo",Friend,2,"Dear Chidera,","Can\'t wait to dance on our wedding night!",09012345678,general',
      '"Engr. Tunde & Family",Family,5,"Dear Uncle Tunde & Family,","We hope to see the whole family there!",2348022222222,bride',
      '"Senator Marcus",VIP,1,"Dear Senator Marcus,","We would be highly honored by your presence.",,groom',
      '"Adama Traore",Colleague,1,"Dear Adama,","Looking forward to celebrating together!",07011111111,both',
      '"Kemi Nelson",Friend,2,"Dear Kemi,","Join us for the best night of our lives!",+2349033333333,general'
    ].join("\n");
    
    // Prefix with UTF-8 BOM so Excel auto-detects commas and accents correctly
    const csvContent = "\uFEFF" + headers + rows;
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", "vowlink_guest_import_template.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("Excel-compatible CSV template downloaded!");
  };

  const handleCsvUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.endsWith(".csv") && !file.name.endsWith(".txt")) {
      toast.error("Please upload a .csv or .txt file.");
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target.result;
      setInputText(text.trim());
      toast.success(`${file.name} loaded successfully — ${text.trim().split(/\r?\n/).filter(Boolean).length} rows detected.`);
    };
    reader.onerror = () => toast.error("Failed to read the file.");
    reader.readAsText(file);
    // Reset the input so the same file can be re-selected
    e.target.value = "";
  };

  return (
    <div className="p-4 sm:p-8 max-w-6xl mx-auto text-white">
      <div className="mb-6">
        <p className="text-xs uppercase tracking-[0.3em] text-[#D8B76A] mb-1">Tools</p>
        <h2 className="font-serif text-3xl sm:text-4xl">Bulk Invitation Import</h2>
        <p className="text-white/40 text-sm mt-1">
          Paste a list of names or upload an Excel/CSV spreadsheet to generate guest invitation links instantly.
        </p>
      </div>

      {/* Spreadsheet Instructions Banner */}
      <div className="mb-6 p-5 rounded-2xl border border-white/10 bg-[#0D1220]/60 text-xs text-white/80 space-y-4 leading-relaxed animate-fade-in backdrop-blur-md">
        <h3 className="font-serif text-sm text-[#D8B76A] font-semibold flex items-center gap-1.5">
          <Icon icon="lucide:file-spreadsheet" className="w-4 h-4 text-[#D8B76A]" /> How to prepare your spreadsheet
        </h3>
        <p className="text-white/60">
          You can format your guest list in Microsoft Excel, Google Sheets, or any spreadsheet tool. Set up your table with the following 7 columns in order:
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-7 gap-3 bg-black/20 p-4 rounded-xl border border-white/5 font-sans">
          <div>
            <strong className="text-white block text-[11px]">1. Guest Name <span className="text-red-400 font-normal">(Req)</span></strong>
            <span className="text-white/40 text-[9px] block mt-0.5">The name shown on the invite card. (e.g. "Mr. & Mrs. Adebayo")</span>
          </div>
          <div>
            <strong className="text-white block text-[11px]">2. Category <span className="text-white/40 font-normal">(Opt)</span></strong>
            <span className="text-white/40 text-[9px] block mt-0.5">Use {GUEST_CATEGORIES.join(", ")}. Unknown labels become "Guest".</span>
          </div>
          <div>
            <strong className="text-white block text-[11px]">3. Seats <span className="text-white/40 font-normal">(Opt)</span></strong>
            <span className="text-white/40 text-[9px] block mt-0.5">Allowed seat count. Defaults to 1. (e.g. "2")</span>
          </div>
          <div>
            <strong className="text-white block text-[11px]">4. Greeting <span className="text-white/40 font-normal">(Opt)</span></strong>
            <span className="text-white/40 text-[9px] block mt-0.5">Custom salutation override. (e.g. "Dear Ade & Kemi,")</span>
          </div>
          <div>
            <strong className="text-white block text-[11px]">5. Custom Msg <span className="text-white/40 font-normal">(Opt)</span></strong>
            <span className="text-white/40 text-[9px] block mt-0.5">Specific invite card note. (Max 170 chars)</span>
          </div>
          <div>
            <strong className="text-white block text-[11px]">6. Phone No <span className="text-white/40 font-normal">(Opt)</span></strong>
            <span className="text-white/40 text-[9px] block mt-0.5">Local or international WhatsApp number. (e.g. "08012345678")</span>
          </div>
          <div>
            <strong className="text-white block text-[11px]">7. Send Invite By <span className="text-white/40 font-normal">(Opt)</span></strong>
            <span className="text-white/40 text-[9px] block mt-0.5">Queue selection. (bride, groom, both, general)</span>
          </div>
        </div>
        <p className="text-[10px] text-white/40 font-normal flex items-start gap-1.5">
          <Icon icon="lucide:lightbulb" className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
          <span>Tip: Click the <strong>Download Template</strong> button below to get a pre-formatted Excel-compatible CSV file. Local phone numbers use the default country below; numbers with + or 00 are treated as already international.</span>
        </p>
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Inputs Panel */}
        <div className="lg:col-span-7 space-y-5 rounded-2xl border border-white/10 bg-[#0D1220] p-5 sm:p-6">
          <div className="flex justify-between items-center">
            <label className="block text-xs uppercase tracking-widest text-[#D8B76A]">Guest List Input</label>
            <div className="flex items-center gap-3">
              {/* Hidden CSV file input */}
              <input
                ref={csvInputRef}
                type="file"
                accept=".csv,.txt"
                onChange={handleCsvUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => csvInputRef.current?.click()}
                className="text-[10px] uppercase font-semibold text-[#7FA6D9] hover:underline flex items-center gap-1"
              >
                <Icon icon="lucide:folder-open" className="w-3.5 h-3.5" /> Upload CSV
              </button>
              <button
                type="button"
                onClick={downloadTemplate}
                className="text-[10px] uppercase font-semibold text-[#3EC58E] hover:underline flex items-center gap-1"
              >
                <Icon icon="lucide:download" className="w-3.5 h-3.5" /> Download Template
              </button>
              <button
                type="button"
                onClick={loadSampleData}
                className="text-[10px] uppercase font-semibold text-[#D8B76A] hover:underline flex items-center gap-1"
              >
                <Icon icon="lucide:sparkles" className="w-3.5 h-3.5" /> Load Sample
              </button>
            </div>
          </div>

          <textarea
            rows={10}
            className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-xs text-white placeholder-white/20 outline-none focus:border-[#D8B76A]/60 font-mono resize-y"
            placeholder={`Format: Guest Name, Category, Seats, Greeting, CustomMessage, PhoneNumber, SendInviteBy
Example:
"Chidera Okonkwo", Friend, 2, "Dear Chidera,", "Can't wait to dance!", 09012345678, general
"Uncle Tunde & Family", Family, 5, "Dear Uncle Tunde & Family,", "We hope to see you all!", 2348022222222, bride`}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
          />

          <div className="space-y-4 pt-2 border-t border-white/5">
            <div>
              <label className="block text-xs uppercase tracking-widest text-white/50 mb-1.5">Default phone country for local numbers</label>
              <select
                value={defaultPhoneCountryIso}
                onChange={(e) => setDefaultPhoneCountryIso(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-xs text-white outline-none focus:border-[#D8B76A]/60"
              >
                {PHONE_COUNTRIES.map((country) => (
                  <option key={country.iso} value={country.iso} className="bg-[#070A13]">
                    {country.name} (+{country.dialCode})
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[10px] text-white/30">Example: with Nigeria selected, 08031234567 imports as 2348031234567.</p>
            </div>

            <div>
              <label className="block text-xs uppercase tracking-widest text-white/50 mb-1.5">Default Greeting template</label>
              <input
                required
                type="text"
                className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-xs text-white placeholder-white/30 focus:border-[#D8B76A]/60 outline-none"
                value={defaultGreeting}
                onChange={(e) => setDefaultGreeting(e.target.value)}
              />
              <p className="mt-1 text-[10px] text-white/30 font-mono">Note: {'{name}'} is replaced with guest name.</p>
            </div>

            <div>
              <label className="block text-xs uppercase tracking-widest text-white/50 mb-1.5">Default custom message</label>
              <textarea
                required
                rows={3}
                className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-xs text-white placeholder-white/30 focus:border-[#D8B76A]/60 outline-none resize-none"
                value={defaultMessage}
                onChange={(e) => setDefaultMessage(e.target.value)}
              />
            </div>
          </div>

          <div className="flex gap-3 pt-3">
            <button
              type="submit"
              disabled={isSubmitting || parsedGuests.length === 0 || !review || readyCount === 0 || !review.summary.fits}
              className="flex-1 rounded-full bg-linear-to-r from-[#D8B76A] to-[#F2D894] py-3 text-xs font-bold uppercase tracking-widest text-[#070A13] transition hover:-translate-y-0.5 disabled:opacity-50"
            >
              {isSubmitting ? "Importing Guests..." : review ? `Import ${readyCount} ready guest${readyCount === 1 ? "" : "s"}` : parsedGuests.length ? "Checking rows…" : "Import Guests"}
            </button>
            <button
              type="button"
              onClick={() => navigate("/admin/invitations")}
              className="rounded-full border border-white/10 px-6 py-3 text-xs text-white/60 hover:text-white hover:border-white/20 transition"
            >
              Cancel
            </button>
          </div>
        </div>

        {/* Right Preview Panel */}
        <div className="lg:col-span-5 space-y-4">
          <label className="block text-xs uppercase tracking-widest text-[#D8B76A]">Import Preview ({parsedGuests.length})</label>
          {reviewError && <p role="alert" className="rounded-xl border border-red-400/30 bg-red-400/10 px-4 py-3 text-xs text-red-300">{reviewError}</p>}
          {review && <div role="status" className="flex flex-wrap gap-2 text-[11px]" data-testid="bulk-review-summary">
            <span className="rounded-full border border-emerald-400/40 px-3 py-1 text-emerald-300">{review.summary.ready} ready · {review.summary.people} people</span>
            {review.summary.duplicate > 0 && <span className="rounded-full border border-[#D8B76A]/50 px-3 py-1 text-[#D8B76A]">{review.summary.duplicate} already on your list or repeated</span>}
            {review.summary.invalid > 0 && <span className="rounded-full border border-red-400/40 px-3 py-1 text-red-300">{review.summary.invalid} need fixing</span>}
          </div>}
          {review?.summary.capacity && (() => {
            const cap = review.summary.capacity
            const unit = cap.unit === 'links' ? 'invitation links' : 'guests (people)'
            return <div data-testid="bulk-capacity" role={review.summary.fits ? 'status' : 'alert'} className={`rounded-xl border px-4 py-3 text-xs ${review.summary.fits ? 'border-white/10 bg-white/3 text-white/75' : 'border-red-400/30 bg-red-400/10 text-red-200'}`}>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
                <dt>Current {unit}</dt><dd className="text-right font-semibold">{cap.current}</dd>
                <dt>New from this import</dt><dd className="text-right font-semibold">{cap.adding}</dd>
                <dt>Duplicate or invalid rows</dt><dd className="text-right font-semibold">{review.summary.duplicate + review.summary.invalid}</dd>
                <dt>Total after import</dt><dd className="text-right font-semibold">{cap.total} of {cap.limit}</dd>
                <dt>Plan capacity left now</dt><dd className="text-right font-semibold">{cap.remaining}</dd>
                {cap.over > 0 && <><dt>Over the allowance</dt><dd className="text-right font-semibold">{cap.over}</dd></>}
              </dl>
              {!review.summary.fits && <p className="mt-2">{review.summary.limitMessage} Nothing has been imported. Remove rows or reduce party sizes{tierLabelFor(user.tier) !== 'Pro' && <>, or <Link to="/admin/billing" className="font-semibold text-[#D8B76A]">upgrade your plan</Link></>}.</p>}
            </div>
          })()}
          <div className="rounded-2xl border border-white/10 overflow-hidden bg-white/3 max-h-120 overflow-y-auto">
            {parsedGuests.length === 0 ? (
              <div className="p-8 text-center text-white/30 text-xs">
                Enter names in the list or upload a CSV file to view real-time import parsing preview here.
              </div>
            ) : (
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-white/10 bg-white/5 uppercase tracking-wider text-white/40">
                    <th className="px-4 py-3 font-semibold">Guest Name</th>
                    <th className="px-4 py-3 font-semibold">Cat. / Seats / Queue</th>
                    <th className="px-4 py-3 font-semibold">Contact & Message</th>
                  </tr>
                </thead>
                <tbody>
                  {parsedGuests.map((guest, i) => { const checked = review?.rows?.[i]; return (
                    <tr key={i} className={`border-b border-white/5 hover:bg-white/3 ${checked && checked.status !== "ready" ? "opacity-70" : ""}`}>
                      <td className="px-4 py-3 font-medium text-white max-w-[140px]">
                        <span className="block truncate">{guest.guestName}</span>
                        {checked && <span className={`mt-1 inline-block rounded-full border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider ${checked.status === "ready" ? "border-emerald-400/40 text-emerald-300" : checked.status === "duplicate" ? "border-[#D8B76A]/50 text-[#D8B76A]" : "border-red-400/40 text-red-300"}`}>{checked.status === "ready" ? "Ready" : checked.status === "duplicate" ? "Skipped" : "Fix"}</span>}
                        {checked && [...checked.issues, ...checked.warnings].map((note) => <span key={note} className={`mt-1 block whitespace-normal text-[10px] font-normal ${checked.issues.includes(note) ? "text-red-300" : "text-white/40"}`}>{note}</span>)}
                      </td>
                      <td className="px-4 py-3 text-white/50">
                        <span className="text-[10px] bg-white/5 px-2 py-0.5 rounded-full block w-fit mb-1">
                          {guest.category}
                          {guest.rawCategory && guest.rawCategory !== guest.category ? " (mapped)" : ""}
                        </span>
                        <span className="text-[10px] text-[#D8B76A] block mb-1">Seats: {guest.allowedGuests}</span>
                        <span className="text-[9px] uppercase tracking-wider bg-white/10 text-white/70 px-2 py-0.5 rounded-full block w-fit">
                          {guest.senderGroup === "bride" ? "Bride" :
                           guest.senderGroup === "groom" ? "Groom" :
                           guest.senderGroup === "both" ? "Both" : "General"}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {guest.phoneNumber && (
                          <div className="text-[#3EC58E] font-mono text-[10px] mb-1 flex items-center gap-1">
                            <Icon icon="lucide:phone" className="w-3 h-3 text-[#3EC58E]" />
                            <span>{guest.phoneNumber}</span>
                          </div>
                        )}
                        <div className="text-[#D8B76A]/80 font-serif italic text-[11px] leading-tight mb-1">{guest.greeting}</div>
                        <div className="text-white/40 text-[10px] leading-tight line-clamp-2">{guest.customMessage}</div>
                      </td>
                    </tr>
                  ); })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </form>
    </div>
  );
};

export default AdminBulkInvitationPage;
