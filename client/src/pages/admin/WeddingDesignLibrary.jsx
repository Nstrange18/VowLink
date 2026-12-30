// The one design picker on the original wedding dashboard: all 88 designs (the 40-design
// library and every original), with the same openings, colours, lettering, live preview and
// image download as Your events. A couple's original card, with its fine-tuning, stays what
// guests see until they choose a design here and save it, and they can return to it.
import { useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import api from "../../utils/api";
import { toast } from "../../utils/toast";
import { useConfirm } from "../../components/ui/alert-dialog";
import EventInvitationCard from "../events/EventInvitationCard";
import InvitationGallery from "../events/InvitationGallery";
import DownloadInvitation from "../events/DownloadInvitation";
import InvitationPreviewDialog from "../events/InvitationPreviewDialog";
import { OPENINGS } from "../events/invitationOpenings";
import { INVITATION_TEMPLATES, templateOf } from "../events/invitationTemplates";
import { readImage } from "../events/EventContentEditors";
import { weddingEventFromAccount, designSettings } from "../events/weddingAccountEvent";
import "../events/eventSetup.css";
import "../events/eventStudio.css";
import "../events/weddingDesignLibrary.css";

const LIBRARY = INVITATION_TEMPLATES;
const DESIGN_COUNT = LIBRARY.filter((template) => !template.own).length;
const SWATCHES = [["Champagne gold", "#96702e"], ["Midnight navy", "#1f3a5f"], ["Sage", "#5f7a5a"], ["Dusty rose", "#a0566a"], ["Burgundy", "#7a2633"], ["Ink", "#26303f"]];
const FONTS = [["classic", "Classic serif", "Timeless and formal"], ["modern", "Modern sans", "Clean and direct"], ["editorial", "Editorial", "Italic, airy capitals"], ["script", "Script", "Handwritten headline"]];
const SIGNATURE = ["signature", "As designed", "The pairing made for this design"];
// The original design that matches the couple's current card, so the picker starts there.
function originalOf(account) {
  const theme = account?.cardTheme;
  if (["floral", "minimalist", "stardust", "forest"].includes(theme)) return `original-${theme === "forest" ? "forest" : theme}`;
  if (theme === "navy") return LIBRARY.find((template) => template.original?.background?.includes("Royal Navy Gold Frame"))?.id || null;
  if (theme === "custom" && account.customCardBg) return LIBRARY.find((template) => template.original?.background === account.customCardBg)?.id || null;
  return null;
}
const SAMPLE_GUEST = { guestName: "Guest", greeting: "Dear Amaka,", allowedGuests: 1 };
const MESSAGE = "You are cordially invited to celebrate our wedding.";
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"], PHOTO_LIMIT = 12 * 1024 * 1024;
const pick = ({ template, accent, font, tone, opening }) => ({ template, accent, font, tone, opening });

export default function WeddingDesignLibrary({ account }) {
  const event = useMemo(() => weddingEventFromAccount(account), [account]);
  const [saved, setSaved] = useState(undefined); // undefined while loading, null for the original card
  const [photo, setPhoto] = useState(null);
  const [values, setValues] = useState(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const [confirm, confirmElement] = useConfirm();

  useEffect(() => {
    let live = true;
    api.get("/auth/invite-design").then(({ data }) => {
      if (!live) return;
      const design = data.design?.template ? pick(data.design) : null;
      setSaved(design); setPhoto(data.design?.photo || null);
      const start = templateOf(originalOf(account) || "modern-romance");
      setValues(design || { template: start.id, accent: start.preset.accent, font: "signature", tone: start.preset.tone, opening: "classic" });
    }).catch(() => { if (live) { setSaved(null); toast.error("Design library not loaded", { description: "Reload the page to try again. Your invitation is unchanged." }); } });
    return () => { live = false; };
  // The account is read once, when the picker opens.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (saved === undefined || !values) return null;
  const settings = designSettings({ ...values, ...(photo ? { photo } : {}) }, MESSAGE);
  const dirty = JSON.stringify(saved) !== JSON.stringify(values);
  const current = saved ? templateOf(saved.template).name : "";
  const chosen = templateOf(values.template);
  const front = chosen.front;
  const tones = front ? front.tones : ["light", "dark"];
  const swatches = front?.palettes?.length ? front.palettes : SWATCHES;
  const fonts = front ? [SIGNATURE, ...FONTS] : FONTS;
  const onOriginalCard = !saved;
  const choose = (template) => setValues((was) => ({ ...was, template: template.id, accent: template.preset.accent, font: template.preset.font, tone: template.preset.tone }));

  async function save() {
    const ok = await confirm({ title: "Change what your guests see?", description: `Every guest link will show ${chosen.name} from now on, with the opening and colours you chose. Your guest list, replies and details stay as they are.${onOriginalCard ? " Your original card and its fine-tuning are kept, and you can return to them at any time." : ""}`, confirmLabel: "Use this design", icon: "lucide:sparkles" });
    if (!ok) return;
    setBusy(true);
    try {
      const { data } = await api.put("/auth/invite-design", { design: values });
      setSaved(pick(data.design)); toast.success("Design saved", { description: "Guests now see this design when they open their invitation." });
    } catch (err) { toast.error("Design not saved", { description: err.response?.data?.message || "Please try again." }); }
    finally { setBusy(false); }
  }
  async function returnToOriginal() {
    const ok = await confirm({ title: "Return to your original design?", description: "Guests will see your original card again, with its background and fine-tuning exactly as you left them.", confirmLabel: "Use original design", icon: "lucide:undo-2" });
    if (!ok) return;
    setBusy(true);
    try { await api.put("/auth/invite-design", { design: null }); setSaved(null); toast.success("Original design restored"); }
    catch (err) { toast.error("Design not changed", { description: err.response?.data?.message || "Please try again." }); }
    finally { setBusy(false); }
  }
  async function uploadArtwork(file) {
    if (!file) return;
    if (!PHOTO_TYPES.includes(file.type) || file.size > PHOTO_LIMIT) { toast.error("Artwork not added", { description: "Use a JPEG, PNG or WebP image up to 12 MB." }); return; }
    if (photo && !(await confirm({ title: "Replace your current picture?", description: "The library keeps one picture. The new artwork takes its place straight away.", confirmLabel: "Replace picture", icon: "lucide:image-up" }))) return;
    setBusy(true);
    try {
      const { data } = await api.put("/auth/invite-design/photo", { image: await readImage(file) });
      setPhoto(data.photo); setValues((was) => ({ ...was, template: "artwork" }));
      toast.success("Artwork uploaded", { description: "Save to show it to your guests." });
    } catch (err) { toast.error("Artwork not saved", { description: err.response?.data?.message || "Please try again." }); }
    finally { setBusy(false); }
  }

  return <section className="event-onboarding event-embedded wedding-library" aria-labelledby="wedding-library-title" style={{ "--invitation-accent": values.accent }}>
    <header className="wedding-library-head">
      <div><p className="eyebrow">VowLink design library</p><h2 id="wedding-library-title">Choose from all {DESIGN_COUNT} designs</h2>
        <p className="field-hint">Previews use your names, date and venue. {saved ? <>Guests currently see <strong>{current}</strong>.</> : <>Guests currently see <strong>your original card</strong>, with your fine-tuning, until you save a design here.</>}</p></div>
      {saved && <button type="button" className="btn" disabled={busy} onClick={returnToOriginal}><Icon icon="lucide:undo-2" aria-hidden="true" />Use original design</button>}
    </header>
    <div className="wedding-library-body">
      <div className="wedding-library-controls">
        <InvitationGallery event={event} values={settings} onChoose={choose} onMood={() => {}} onArtwork={uploadArtwork} artworkBusy={busy} library={LIBRARY} pinLabel={saved ? "In use" : originalOf(account) ? "Your current card" : "Previewing"} />
        <div className="design-group wl-colour event-form" style={{ "--thumb-accent": values.accent }}><p className="design-label" id="wl-colour">{front?.fixedColours ? "Line colour" : "Accent colour"}</p>
          {front?.fixedColours && <p className="field-hint">This original design keeps its own artwork and text colours. The colour you pick draws its dividing lines; the first swatch is its own colour.</p>}
          <div className="swatches" role="radiogroup" aria-labelledby="wl-colour">{swatches.map(([name, hex]) => <label key={hex} className="swatch" title={name} style={{ "--swatch": hex }}>
            <input type="radio" name="wl-accent" value={hex} checked={values.accent.toLowerCase() === hex.toLowerCase()} onChange={() => setValues((was) => ({ ...was, accent: hex }))} aria-label={name} /><span /></label>)}
            <label className="swatch-custom"><input type="color" value={values.accent} onChange={(e) => setValues((was) => ({ ...was, accent: e.target.value }))} aria-label="Custom colour" />Custom</label></div></div>
        <div className="design-group wl-fonts"><p className="design-label" id="wl-font">Lettering</p>
          <div className="wl-font-grid" role="radiogroup" aria-labelledby="wl-font">{fonts.map(([key, title, note]) => <label key={key} className="wl-font">
            <input type="radio" name="wl-font" value={key} checked={values.font === key} onChange={() => setValues((was) => ({ ...was, font: key }))} aria-label={title} />
            <span className={`wl-font-sample font-${key}${key === "signature" ? ` is-${values.template}` : ""}`} aria-hidden="true">Aa</span><span className="wl-opening-text"><strong>{title}</strong><small>{note}</small></span></label>)}</div></div>
        {tones.length > 1 && <div className="design-group wl-tone"><p className="design-label">Card tone</p><div className="segmented" role="group" aria-label="Card tone">{tones.map((tone) => <button key={tone} type="button" aria-pressed={values.tone === tone} onClick={() => setValues((was) => ({ ...was, tone }))}>{tone === "dark" ? "Midnight" : "Light paper"}</button>)}</div></div>}
        <div className="design-group wl-openings"><div className="wl-group-head"><p className="design-label" id="wl-opening">Opening</p>
            {values.opening !== "direct" && <button type="button" className="wl-link-button" onClick={() => setPreview({ play: true })}><Icon icon="lucide:play" aria-hidden="true" />Preview opening</button>}</div>
          <div className="wl-opening-grid" role="radiogroup" aria-labelledby="wl-opening">{OPENINGS.map((item) => <label key={item.id} className="wl-opening">
            <input type="radio" name="wl-opening" value={item.id} checked={values.opening === item.id} onChange={() => setValues((was) => ({ ...was, opening: item.id }))} aria-label={item.name} />
            <span className="wl-opening-icon" aria-hidden="true"><Icon icon={item.icon} /></span><span className="wl-opening-text"><strong>{item.name}</strong><small>{item.note}</small></span>
            <span className="wl-opening-check" aria-hidden="true"><Icon icon="lucide:check" /></span></label>)}</div>
        </div>
        <div className="wedding-library-actions">
          <button type="button" className="btn is-primary" disabled={busy || (!dirty && saved)} onClick={save}>{saved && !dirty ? "Saved" : "Use this design for my guests"}</button>
          {dirty && saved && <button type="button" className="btn" disabled={busy} onClick={() => setValues(saved)}>Discard changes</button>}
        </div>
      </div>
      <div className="wedding-library-stage" aria-label="Design preview">
        <div className="stage-toolbar"><p className="eyebrow">Live preview</p><button type="button" className="btn stage-full" onClick={() => setPreview({ play: false })}><Icon icon="lucide:maximize-2" aria-hidden="true" />View as guest</button></div>
        <div className="stage-frame is-mobile"><div className="device"><EventInvitationCard event={event} settings={settings} guest={SAMPLE_GUEST} /></div></div>
        <DownloadInvitation event={event} settings={settings} />
      </div>
    </div>
    {preview && <InvitationPreviewDialog event={event} settings={settings} guest={SAMPLE_GUEST} playOpening={preview.play} onClose={() => setPreview(null)} />}
    {confirmElement}
  </section>;
}
