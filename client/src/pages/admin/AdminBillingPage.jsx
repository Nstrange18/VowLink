import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "../../utils/toast";
import api from "../../utils/api";
import { Icon } from "@iconify/react";
import { CURRENCIES, RATE_DATE, RATE_SOURCE, formatNgnPrice } from "../../utils/pricingCurrencies";

const INCLUDED_WHATSAPP_SENDS = 100;
const BILLING_CURRENCY_STORAGE_KEY = "vowlink-billing-currency";
const PAYSTACK_PUBLIC_KEY = import.meta.env.VITE_PAYSTACK_PUBLIC_KEY?.trim();

const WHATSAPP_SEND_PACKS = [
  {
    id: "whatsapp_100",
    sends: 100,
    priceInNgn: 5000,
    label: "Top up 100 sends",
    description: "Best for a small extra guest list or family additions.",
  },
  {
    id: "whatsapp_250",
    sends: 250,
    priceInNgn: 12000,
    label: "Top up 250 sends",
    description: "Best value for medium weddings with extra invite rounds.",
    badge: "Popular",
  },
  {
    id: "whatsapp_500",
    sends: 500,
    priceInNgn: 22000,
    label: "Top up 500 sends",
    description: "Best for large guest lists and organized follow-up sending.",
  },
];

const PLANS = [
  {
    id: "free",
    name: "Classic Plan",
    priceInNgn: 1500,
    period: "one-time",
    description: "A polished starter invitation package for intimate weddings.",
    color: "border-white/10 bg-white/5",
    features: [
      { text: "1 invitation link, or up to 20 guests across several links", enabled: true },
      { text: "Up to 20 RSVP responses on a single link", enabled: true },
      { text: "Basic invitation dashboard", enabled: true },
      { text: "All 88 invitation designs, colours, lettering and custom artwork", enabled: true },
      { text: "Basic event details section", enabled: true },
      { text: "Your colours, maps and guest directions", enabled: true },
      { text: "Option to hide the Made with VowLink footer", enabled: true },
      { text: "QR check-in and usher access", enabled: false },
      { text: "Personalized guest links", enabled: false },
      { text: "Bulk guest import", enabled: false },
      { text: "Photo gallery up to 3 images", enabled: true },
      { text: "Background music", enabled: false },
      { text: "Premium guest tools", enabled: false },
    ],
  },
  {
    id: "plus",
    name: "Plus Plan",
    priceInNgn: 2000,
    period: "one-time",
    description: "Unlock richer guest tools, personalized links and stronger sharing controls.",
    color: "border-[#7FA6D9]/30 bg-[#7FA6D9]/5 hover:border-[#7FA6D9]/60",
    badge: "Most Popular",
    features: [
      { text: "Up to 100 personalized guest links", enabled: true },
      { text: "Up to 100 RSVP responses", enabled: true },
      { text: "Bulk guest import from CSV", enabled: true },
      { text: "Guest categories and sender groups", enabled: true },
      { text: "Option to hide the Made with VowLink footer", enabled: true },
      { text: "Individual guest entry QR codes", enabled: true },
      { text: "Check-in mode: scan QR passes, search guests, check in by hand and undo", enabled: true },
      { text: "Usher PIN access with QR scanning", enabled: true },
      { text: "All 88 invitation designs and page backgrounds", enabled: true },
      { text: "Couple photo overlay and background music", enabled: true },
      { text: "Photo gallery up to 10 images", enabled: true },
      { text: "Full venue contacts and pricing", enabled: true },
      { text: "Advanced usher guest search", enabled: false },
      { text: "Seating chart and table management", enabled: false },
      { text: "Printable guest QR sheets", enabled: false },
      { text: "RSVP CSV export", enabled: false },
      { text: "Bulk WhatsApp invite sender", enabled: false },
    ],
  },
  {
    id: "pro",
    name: "Pro Plan",
    priceInNgn: 5000,
    period: "one-time",
    description: "Ultimate wedding invitation and planning experience.",
    color: "border-[#D8B76A]/40 bg-[#D8B76A]/5 hover:border-[#D8B76A] shadow-[0_0_25px_rgba(216,183,106,0.15)]",
    badge: "Ultimate Tier",
    features: [
      { text: "Up to 500 personalized guest links", enabled: true },
      { text: "Up to 500 RSVP responses", enabled: true },
      { text: "Everything in Plus", enabled: true },
      { text: "Advanced usher guest search", enabled: true },
      { text: "Printable guest QR sheets", enabled: true },
      { text: "RSVP CSV export", enabled: true },
      { text: "Seating chart and table management", enabled: true },
      { text: `${INCLUDED_WHATSAPP_SENDS} one-click WhatsApp invite sends`, enabled: true },
      { text: "Manual WhatsApp opening remains unlimited", enabled: true },
      { text: "WhatsApp sent-status tracking", enabled: true },
      { text: "All 88 invitation designs, including animated themes", enabled: true },
      { text: "Photo gallery up to 25 images", enabled: true },
      { text: "AI tools coming soon", enabled: false },
      { text: "Venue shortlist and direct inquiries", enabled: true },
    ],
  },
];

const loadPaystackScript = () => {
  return new Promise((resolve) => {
    if (window.PaystackPop) {
      resolve(true);
      return;
    }
    const script = document.createElement("script");
    script.src = "https://js.paystack.co/v2/inline.js";
    script.async = true;
    script.onload = () => {
      resolve(true);
    };
    script.onerror = () => {
      resolve(false);
    };
    document.body.appendChild(script);
  });
};

const isLocal = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";

const PLAN_LABELS = {
  unpaid: "Trial",
  free: "Classic",
  plus: "Plus",
  pro: "Pro",
};

const ACTIVATION_COPY = {
  free: {
    title: "Classic activated",
    body: "You can now create your invitation, collect up to 20 RSVPs, and use every invitation design.",
  },
  plus: {
    title: "Plus activated",
    body: "You can now use personalized guest links, guest QR codes, check-in mode with guest search, manual check-in and undo, usher PIN access, gallery photos, music, and full venue details.",
  },
  pro: {
    title: "Pro activated",
    body: "You can now use advanced usher guest search, seating, printable QR sheets, RSVP export, and bulk WhatsApp. AI tools are coming soon.",
  },
};

const AdminBillingPage = () => {
  const [user, setUser] = useState(
    JSON.parse(localStorage.getItem("user") || "{}")
  );
  const [currency, setCurrency] = useState(() => {
    const stored = localStorage.getItem(BILLING_CURRENCY_STORAGE_KEY);
    return Object.hasOwn(CURRENCIES, stored) ? stored : "NGN";
  });
  const [loadingPaystack, setLoadingPaystack] = useState(false);
  const [checkoutLocked, setCheckoutLocked] = useState(false);
  const checkoutSubmittingRef = useRef(false);
  const [devBypassLocked, setDevBypassLocked] = useState(false);
  const devBypassSubmittingRef = useRef(false);
  const [activationNotice, setActivationNotice] = useState(null);
  const [whatsappPackUsage, setWhatsappPackUsage] = useState(null);

  const currentTier = user.tier || "unpaid";
  const callbackHandled = useRef(false);
  const activatePlan = useCallback(async (tier, reference) => {
    const plan = PLANS.find(item => item.id === tier);
    if (!plan) throw new Error("Invalid payment plan.");
    const res = await api.post("/auth/upgrade/verify", { reference, tier });
    const callbackUrl = new URL(window.location.href);
    if (callbackUrl.searchParams.get("reference") === reference || callbackUrl.searchParams.get("trxref") === reference) {
      for (const key of ["reference", "trxref", "paymentTier"]) callbackUrl.searchParams.delete(key);
      window.history.replaceState(null, "", callbackUrl.pathname + callbackUrl.search);
    }
    localStorage.setItem("token", res.data.accessToken);
    localStorage.setItem("user", JSON.stringify(res.data.user));
    sessionStorage.setItem("vowlink-plan-activated", JSON.stringify({ tier, name: plan.name, ...(ACTIVATION_COPY[tier] || {}) }));
    setUser(res.data.user);
    toast.success(`${plan.name} activated.`);
    window.location.reload();
  }, []);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reference = params.get("reference") || params.get("trxref");
    const tier = params.get("paymentTier");
    if (!reference || !PLANS.some(plan => plan.id === tier) || callbackHandled.current) return;
    callbackHandled.current = true;
    activatePlan(tier, reference).catch(error => toast.error(error.response?.data?.message || `Payment verification is pending. Refresh to retry, or contact support with reference ${reference}.`));
  }, [activatePlan]);

  useEffect(() => {
    const stored = sessionStorage.getItem("vowlink-plan-activated");
    if (!stored) return;
    sessionStorage.removeItem("vowlink-plan-activated");
    try {
      const parsed = JSON.parse(stored);
      setActivationNotice(parsed);
    } catch {
      setActivationNotice(null);
    }
  }, []);

  useEffect(() => {
    if ((user.tier || "unpaid") !== "pro") return;
    let mounted = true;
    api
      .get("/whatsapp/send-packs")
      .then((res) => {
        if (mounted) setWhatsappPackUsage(res.data.usage || null);
      })
      .catch(() => {
        if (mounted) setWhatsappPackUsage(null);
      });
    return () => {
      mounted = false;
    };
  }, [user.tier]);

  useEffect(() => {
    localStorage.setItem(BILLING_CURRENCY_STORAGE_KEY, currency);
  }, [currency]);

  const getFormattedNgnPrice = (priceInNgn) => formatNgnPrice(priceInNgn, currency);

  const getFormattedPrice = (plan) => getFormattedNgnPrice(plan.priceInNgn);
  // An upgrade pays only the difference from the plan already held (the server decides).
  const heldPlan = PLANS.find(item => item.id === currentTier);
  const payableNgn = (plan) => heldPlan && plan.priceInNgn > heldPlan.priceInNgn ? plan.priceInNgn - heldPlan.priceInNgn : plan.priceInNgn;

  const handleOpenCheckout = async (plan) => {
    if (checkoutSubmittingRef.current) return;

    if (plan.id === currentTier) {
      toast.info(`You are already subscribed to the ${plan.name}.`);
      return;
    }

    checkoutSubmittingRef.current = true;
    setCheckoutLocked(true);
    setLoadingPaystack(true);
    const releaseCheckout = () => {
      checkoutSubmittingRef.current = false;
      setCheckoutLocked(false);
      setLoadingPaystack(false);
    };
    try {
      const { data: checkout } = await api.post("/auth/upgrade/initialize", { tier: plan.id });
      // A stale cached page must not charge an amount different from its display.
      if (checkout.currency !== "NGN" || checkout.amount !== payableNgn(plan) * 100) {
        throw new Error("Prices have changed. Reload this page before paying.");
      }
      const loaded = await loadPaystackScript();
      setLoadingPaystack(false);
      const callbacks = {
      onSuccess: async (transaction) => {
        toast.info("Payment received. Activating your plan...");
        try {
          await activatePlan(plan.id, transaction.reference);
        } catch (err) {
          toast.error(err.response?.data?.message || "Payment was received, but the plan was not activated yet. Please contact support.");
          releaseCheckout();
        }
      },
      onCancel: () => {
        releaseCheckout();
        toast.info("Payment cancelled.");
      },
      onError: () => { releaseCheckout(); toast.error("Could not open checkout. Please retry."); },
    };
      if (loaded && typeof window.PaystackPop === "function") {
        const paystack = new window.PaystackPop();
        if (typeof paystack.resumeTransaction === "function") {
          paystack.resumeTransaction(checkout.accessCode, callbacks);
          return;
        }
      }
      // Old SDKs use the same server-created transaction via hosted checkout.
      if (!/^https:\/\/checkout\.paystack\.com\/[a-zA-Z0-9_-]+$/.test(checkout.authorizationUrl || "")) throw new Error("Checkout is not ready. Please retry.");
      window.open(checkout.authorizationUrl, "_self");
    } catch (error) {
      releaseCheckout();
      toast.error(error.response?.data?.message || error.message || "Could not initialize checkout. Please retry.");
    }
  };

  const handleOpenWhatsAppPackCheckout = async (pack) => {
    if (checkoutSubmittingRef.current) return;

    if (!PAYSTACK_PUBLIC_KEY?.startsWith("pk_")) {
      toast.error("Payments are temporarily unavailable. Please contact support.");
      return;
    }

    if (currentTier !== "pro") {
      toast.info("WhatsApp send packs are available after upgrading to Pro.");
      return;
    }

    checkoutSubmittingRef.current = true;
    setCheckoutLocked(true);
    setLoadingPaystack(true);
    const loaded = await loadPaystackScript();
    setLoadingPaystack(false);

    if (!loaded) {
      checkoutSubmittingRef.current = false;
      setCheckoutLocked(false);
      toast.error("Could not open checkout. Check your connection.");
      return;
    }

    const releaseCheckout = () => {
      checkoutSubmittingRef.current = false;
      setCheckoutLocked(false);
    };

    const paystackOptions = {
      key: PAYSTACK_PUBLIC_KEY,
      email: user.email,
      amount: pack.priceInNgn * 100,
      currency: "NGN",
      metadata: {
        paymentType: "whatsapp_send_pack",
        packId: pack.id,
        userId: user.id || user._id,
      },
      onSuccess: async (transaction) => {
        toast.info("Payment received. Adding sends...");
        try {
          const res = await api.post("/whatsapp/send-packs/verify", {
            reference: transaction.reference,
            packId: pack.id,
          });
          setWhatsappPackUsage(res.data.usage || null);
          toast.success(res.data.message || `${pack.sends} WhatsApp sends added.`);
          releaseCheckout();
        } catch (err) {
          toast.error(err.response?.data?.message || "Payment was received, but sends were not added yet. Please contact support.");
          releaseCheckout();
        }
      },
      onCancel: () => {
        releaseCheckout();
        toast.info("Payment cancelled.");
      },
    };

    if (typeof window.PaystackPop === "function") {
      try {
        const paystack = new window.PaystackPop();
        paystack.newTransaction(paystackOptions);
        return;
      } catch (e) {
        console.warn("Paystack Pop V2 instantiation failed, falling back to V1 setup", e);
      }
    }

    if (window.PaystackPop && typeof window.PaystackPop.setup === "function") {
      const handler = window.PaystackPop.setup({
        ...paystackOptions,
        callback: paystackOptions.onSuccess,
        onClose: paystackOptions.onCancel,
      });
      handler.openIframe();
    } else {
      releaseCheckout();
      toast.error("Checkout is not ready. Please refresh and try again.");
    }
  };

  const handleDevBypass = async (plan) => {
    if (devBypassSubmittingRef.current) return;

    devBypassSubmittingRef.current = true;
    setDevBypassLocked(true);
    try {
      const res = await api.post("/auth/upgrade", { tier: plan.id });
      localStorage.setItem("token", res.data.accessToken);
      localStorage.setItem("user", JSON.stringify(res.data.user));
      sessionStorage.setItem(
        "vowlink-plan-activated",
        JSON.stringify({
          tier: plan.id,
          name: plan.name,
          ...(ACTIVATION_COPY[plan.id] || {}),
        }),
      );
      toast.success(`[DEV] ${plan.name} activated.`);
      window.location.reload();
    } catch (err) {
      toast.error(err.response?.data?.message || "Dev bypass failed.");
      devBypassSubmittingRef.current = false;
      setDevBypassLocked(false);
    }
  };

  return (
    <div className="p-4 sm:p-8 max-w-6xl mx-auto">
      {loadingPaystack && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs">
          <div className="bg-[#090D19] border border-white/10 p-6 rounded-2xl text-center space-y-4 shadow-2xl">
            <div className="h-10 w-10 rounded-full border-4 border-white/10 border-t-[#D8B76A] animate-spin mx-auto" />
            <p className="text-white text-xs font-semibold">Opening secure checkout...</p>
          </div>
        </div>
      )}

      <div className="mb-8 flex justify-between items-start gap-4 flex-wrap">
        <div>
          <p className="text-xs uppercase tracking-[0.3em] text-[#D8B76A] mb-1">Pricing Plans</p>
          <h2 className="font-serif text-3xl sm:text-4xl text-white">Billing & Subscription</h2>
          <p className="text-white/40 text-sm mt-2 max-w-2xl">
            Every invitation design is open on every plan. Upgrade for more guests, bulk guest creation, check-in tools and suggested venue details.
          </p>
          <div className="mt-3 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-white/50">
            <Icon icon="lucide:badge-check" className="h-3.5 w-3.5 text-[#D8B76A]" />
            Current plan: <span className="text-white">{PLAN_LABELS[currentTier] || currentTier}</span>
          </div>
      </div>
      <div className="flex flex-col gap-3">
        <div className="bg-[#090D19] border border-white/10 p-4 rounded-2xl flex flex-col gap-1.5 min-w-44">
          <label className="block text-[10px] uppercase tracking-wider text-white/50 font-bold">Display currency</label>
          <select
            className="w-full rounded-xl border border-white/10 bg-[#070A13] px-3 py-2 text-xs text-white outline-none focus:border-[#D8B76A]/60"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
          >
            {Object.keys(CURRENCIES).map((key) => (
              <option key={key} value={key}>
                {CURRENCIES[key].label}
              </option>
            ))}
          </select>
          <p className="text-xs text-white/60">Checkout is charged in NGN. Paystack may add a processing fee to this price. You will see the final amount on Paystack’s checkout before you pay. Other currencies are estimates; your bank sets its exchange rate. <a className="rounded-sm text-white/50 underline underline-offset-2 hover:text-white/75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D8B76A]" href={RATE_SOURCE} target="_blank" rel="noreferrer" aria-label="Exchange rates provided by ExchangeRate-API" title={`ExchangeRate-API · rates verified ${RATE_DATE}`}>Exchange rates</a></p>
        </div>
        </div>
      </div>

      {activationNotice && (
        <div className="mb-6 rounded-3xl border border-emerald-400/20 bg-emerald-400/10 p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-emerald-400/25 bg-emerald-400/10 text-emerald-300">
                <Icon icon="lucide:check-circle-2" className="h-5 w-5" />
              </span>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-emerald-300">Payment Confirmed</p>
                <h3 className="mt-1 font-serif text-2xl text-white">{activationNotice.title || `${activationNotice.name} activated`}</h3>
                <p className="mt-1 max-w-2xl text-xs leading-relaxed text-white/60">{activationNotice.body}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setActivationNotice(null)}
                className="inline-flex items-center justify-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-4 py-2 text-[10px] font-bold uppercase tracking-wider text-emerald-200 transition hover:bg-emerald-400/15"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {currentTier === "unpaid" && (
        <div className="mb-6 rounded-3xl border border-[#D8B76A]/25 bg-[#D8B76A]/10 p-5">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#D8B76A]/30 bg-[#D8B76A]/10 text-[#D8B76A]">
              <Icon icon="lucide:lock-keyhole" className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-[#D8B76A]">Trial Workspace</p>
              <h3 className="mt-1 font-serif text-2xl text-white">Choose a plan to publish invitations</h3>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-white/60">
                Trial accounts can view the dashboard and compare plans, but live invitations, RSVPs, downloads, venue contacts, WhatsApp sending, and check-in tools stay locked until payment succeeds.
              </p>
            </div>
          </div>
        </div>
      )}

      <section className="mb-6 overflow-hidden rounded-3xl border border-[#D8B76A]/20 bg-[#0D1220] shadow-[0_20px_80px_rgba(0,0,0,0.18)]">
        <div className="grid lg:grid-cols-[1.05fr_0.95fr]">
          <div className="border-b border-white/10 p-5 sm:p-6 lg:border-b-0 lg:border-r">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#D8B76A]/30 bg-[#D8B76A]/10 text-[#D8B76A]">
                <Icon icon="lucide:sparkles" className="h-5 w-5" />
              </span>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-[#D8B76A]">Choose with confidence</p>
                <h3 className="mt-2 font-serif text-2xl text-white sm:text-3xl">
                  Pick the package that matches your guest list, not just your budget.
                </h3>
                <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/60">
                  VowLink keeps the wedding experience polished from first invite to gate check-in. Start simple for intimate events, or move to Pro when you need guest-specific links, RSVP control, seating, exports, and WhatsApp delivery from one dashboard.
                </p>
              </div>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              {[
                ["Classic", "Best for one beautiful invite and a small RSVP list."],
                ["Plus", "Best when every guest needs their own link and QR code."],
                ["Pro", "Best for larger weddings with usher guest search, seating, exports, and WhatsApp sending."],
              ].map(([label, copy]) => (
                <div key={label} className="rounded-2xl border border-white/10 bg-white/4 p-4">
                  <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-white/35">{label}</p>
                  <p className="mt-2 text-xs leading-relaxed text-white/60">{copy}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-[#D8B76A]/8 p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-emerald-300/25 bg-emerald-300/10 text-emerald-300">
                <Icon icon="lucide:send" className="h-5 w-5" />
              </span>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-emerald-300">WhatsApp sending</p>
                <h3 className="mt-2 font-serif text-2xl text-white">Pro includes your first {INCLUDED_WHATSAPP_SENDS} one-click sends.</h3>
                <p className="mt-3 text-sm leading-relaxed text-white/60">
                  Bigger guest lists can add more WhatsApp send packs only when needed. Manual WhatsApp opening stays available, while one-click sending is reserved for guests you want VowLink to submit through the official WhatsApp channel.
                </p>
              </div>
            </div>

            <div className="mt-5 rounded-2xl border border-white/10 bg-[#070A13]/60 p-4">
              <p className="text-xs font-semibold text-white">Fair-use protection</p>
              <p className="mt-2 text-xs leading-relaxed text-white/55">
                Sends are counted when they are submitted, so deleting guests or retrying the same number does not reset the allowance. This keeps pricing fair for couples while protecting VowLink from repeated marketing-message costs.
              </p>
            </div>
          </div>
        </div>
      </section>


      <div className="mb-6 grid gap-3 md:grid-cols-4">
        {[
          ["Trial", "Account preview. Compare plans and activate billing."],
          ["Classic", "NGN 1,500. 1 invitation link or up to 20 guests, every design, no check-in."],
          ["Plus", "NGN 2,000. 100 guests, personalized links, check-in mode with search, manual check-in and usher PIN access."],
          ["Pro", `NGN 5,000. Everything in Plus, advanced usher search, seating, exports, and ${INCLUDED_WHATSAPP_SENDS} one-click WhatsApp sends.`],
        ].map(([label, copy]) => (
          <div key={label} className="rounded-2xl border border-white/10 bg-white/5 p-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-[#D8B76A]">{label}</p>
            <p className="mt-2 text-xs leading-relaxed text-white/55">{copy}</p>
          </div>
        ))}
      </div>

      {/* Plans Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
        {PLANS.map((plan) => {
          const isActive = plan.id === currentTier;
          const isIncluded = PLANS.findIndex(item => item.id === currentTier) > PLANS.findIndex(item => item.id === plan.id);
          return (
            <div
              key={plan.id}
              className={`rounded-3xl border p-6 flex flex-col justify-between transition-all duration-300 relative ${plan.color} ${
                isActive ? "ring-2 ring-[#D8B76A] border-transparent" : ""
              }`}
            >
              {/* Badge */}
              {plan.badge && (
                <span className="absolute -top-3 right-6 rounded-full bg-[#D8B76A] px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-[#070A13]">
                  {plan.badge}
                </span>
              )}

              <div>
                <h3 className="text-xl font-medium text-white mb-1">{plan.name}</h3>
                <p className="text-white/40 text-xs mb-4">{plan.description}</p>
                <div className="flex items-baseline gap-1 mb-6">
                  <span className="text-3xl font-bold text-white tracking-tight">
                    {getFormattedPrice(plan)}
                  </span>
                  <span className="text-white/40 text-xs">/ {plan.period}</span>
                </div>
                {!isActive && !isIncluded && payableNgn(plan) !== plan.priceInNgn && <p className="mb-6 -mt-4 text-sm text-[#D8B76A]">Upgrade from {heldPlan.name.replace(" Plan", "")} for {getFormattedNgnPrice(payableNgn(plan))}. You only pay the difference.</p>}
                {currency !== "NGN" && <p className="mb-6 text-sm text-white/60">Estimated conversion · charged {formatNgnPrice(payableNgn(plan), "NGN")}</p>}
                <hr className="border-white/10 mb-6" />

                {/* Features */}
                <ul className="space-y-3.5 mb-8">
                  {plan.features.map((feature, i) => (
                    <li key={i} className="flex items-start gap-2.5 text-sm">
                      <span className={`text-base leading-none select-none ${feature.enabled ? "text-[#D8B76A]" : "text-white/20"}`}>
                        <Icon icon={feature.enabled ? "lucide:check" : "lucide:x"} className="h-4 w-4" />
                      </span>
                      <span className={feature.enabled ? "text-white/80" : "text-white/30 line-through decoration-white/10"}>
                        {feature.text}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Action Buttons */}
              <div className="space-y-2">
                <button
                  onClick={() => handleOpenCheckout(plan)}
                  disabled={checkoutLocked || isActive || isIncluded}
                  className={`w-full py-3 rounded-full text-xs font-semibold uppercase tracking-widest transition duration-300 ${
                    isActive
                      ? "bg-[#D8B76A]/10 border border-[#D8B76A]/30 text-[#D8B76A] cursor-default"
                      : plan.id === "pro"
                      ? "bg-linear-to-r from-[#D8B76A] to-[#F2D894] text-[#070A13] hover:-translate-y-0.5 hover:shadow-[0_8px_24px_rgba(216,183,106,0.2)]"
                      : "bg-white/10 text-white hover:bg-white/15"
                  }`}
                >
                  {isActive ? "Current Plan" : isIncluded ? "Included in your plan" : `Upgrade to ${plan.name}`}
                </button>

                {/* Dev Bypass Quick Trigger */}
                {isLocal && !isActive && (
                  <button
                    onClick={() => handleDevBypass(plan)}
                    disabled={checkoutLocked || devBypassLocked}
                    className="w-full text-center text-[10px] text-[#D8B76A]/50 hover:text-[#D8B76A] py-1 border border-dashed border-white/10 rounded-full hover:border-[#D8B76A]/30 transition"
                  >
                    <span className="inline-flex items-center justify-center gap-1.5">
                      <Icon icon="lucide:zap" className="h-3.5 w-3.5" />
                      Dev Bypass Activation
                    </span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {currentTier === "pro" ? (
        <section className="mt-6 rounded-3xl border border-emerald-300/20 bg-emerald-400/8 p-5 sm:p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-emerald-300">WhatsApp send packs</p>
              <h3 className="mt-2 font-serif text-2xl text-white sm:text-3xl">Add more one-click sends when your guest list grows.</h3>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/60">
                Your Pro plan already includes {INCLUDED_WHATSAPP_SENDS} sends. Buy only the extra official WhatsApp submissions you need for larger guest lists.
              </p>
            </div>
            {whatsappPackUsage && (
              <div className="rounded-2xl border border-white/10 bg-[#070A13]/70 px-4 py-3 text-sm text-white/70">
                <span className="font-semibold text-white">{whatsappPackUsage.remaining}</span> left from{" "}
                <span className="font-semibold text-white">{whatsappPackUsage.limit}</span> total sends
              </div>
            )}
          </div>

          <div className="mt-5 grid gap-3 md:grid-cols-3">
            {WHATSAPP_SEND_PACKS.map((pack) => (
              <div key={pack.id} className="relative rounded-2xl border border-white/10 bg-[#0D1220] p-4">
                {pack.badge && (
                  <span className="absolute right-4 top-4 rounded-full bg-emerald-300 px-2.5 py-1 text-[9px] font-bold uppercase tracking-widest text-[#07130e]">
                    {pack.badge}
                  </span>
                )}
                <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-emerald-300">{pack.sends} sends</p>
                <h4 className="mt-2 pr-20 text-lg font-semibold text-white">{pack.label}</h4>
                <p className="mt-2 min-h-10 text-xs leading-relaxed text-white/55">{pack.description}</p>
                <div className="mt-4 flex items-center justify-between gap-3">
                  <p className="text-xl font-bold text-white">{getFormattedNgnPrice(pack.priceInNgn)}</p>
                  <button
                    type="button"
                    onClick={() => handleOpenWhatsAppPackCheckout(pack)}
                    disabled={checkoutLocked}
                    className="rounded-full bg-emerald-300 px-4 py-2 text-[10px] font-bold uppercase tracking-wider text-[#07130e] transition hover:bg-emerald-200 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Buy pack
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <section className="mt-6 rounded-3xl border border-emerald-300/15 bg-emerald-400/6 p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-emerald-300/25 bg-emerald-300/10 text-emerald-300">
                <Icon icon="lucide:send" className="h-5 w-5" />
              </span>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-emerald-300">
                  WhatsApp sending
                </p>
                <h3 className="mt-2 font-serif text-2xl text-white">
                  One-click WhatsApp sends are available on Pro.
                </h3>
                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/60">
                  Classic and Plus keep manual WhatsApp opening. Upgrade to Pro to unlock the included one-click sends; extra send packs become available after Pro is active.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const proPlan = PLANS.find((plan) => plan.id === "pro");
                if (proPlan) handleOpenCheckout(proPlan);
              }}
              disabled={checkoutLocked}
              className="shrink-0 rounded-full bg-emerald-300 px-5 py-3 text-[10px] font-bold uppercase tracking-wider text-[#07130e] transition hover:bg-emerald-200 disabled:cursor-not-allowed disabled:opacity-45"
            >
              Upgrade to Pro
            </button>
          </div>
        </section>
      )}
    </div>
  );
};

export default AdminBillingPage;
