import Wordmark from '../components/Wordmark'
import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@iconify/react'
import LandingFooter from '../components/landing/LandingFooter'
import HeroStage from '../components/landing/HeroStage'
import { getStoredSession } from '../components/landing/getLandingSession'
import { DESIGNS, EVERY_PLAN, FAQ, OCCASIONS, PLANS, designImage } from '../components/landing/landingContent'
import { vendorMarketplaceEnabled } from '../utils/features'
import './LandingPage.css'

const naira = amount => `₦${amount.toLocaleString('en-NG')}`
const reduceMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

function SectionLink({ target, children, className = '', onNavigate }) {
  return <a href={`#${target}`} className={className} onClick={(event) => {
    const section = document.getElementById(target)
    if (!section) return
    event.preventDefault()
    onNavigate?.()
    window.history.replaceState(window.history.state, '', `#${target}`)
    section.focus({ preventScroll: true })
    section.scrollIntoView({ behavior: reduceMotion() ? 'instant' : 'smooth' })
  }}>{children}</a>
}

function StartLink({ session, children = 'Create your event', compact = false, quiet = false }) {
  return <Link className={`vl-button${quiet ? ' is-quiet' : ''}`} to={session ? session.dashboardPath : '/signup'}>
    {session ? (compact ? 'Dashboard' : session.dashboardLabel) : children}<Icon icon="lucide:arrow-up-right" aria-hidden="true" />
  </Link>
}

const NAV = [['designs', 'Designs'], ['how-it-works', 'How it works'], ['event-day', 'Event day'], ['pricing', 'Pricing'], ['questions', 'Questions']]

function LandingNav({ session }) {
  const [open, setOpen] = useState(false)
  const menuButton = useRef(null)
  return <header className="vl-header" onKeyDown={(event) => {
    if (event.key === 'Escape' && open) { setOpen(false); menuButton.current?.focus() }
  }} onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
  }}>
    <div className="vl-nav-shell">
      <Link to="/" className="vl-brand" aria-label="VowLink home"><img src="/vowlink-mark.webp" alt="" width="30" height="30" /><Wordmark /></Link>
      <nav id="landing-navigation" className={`vl-nav-links ${open ? 'is-open' : ''}`} aria-label="Main navigation">
        {NAV.map(([target, label]) => <SectionLink key={target} target={target} onNavigate={() => setOpen(false)}>{label}</SectionLink>)}
        {vendorMarketplaceEnabled && <Link to="/vendors">Vendors</Link>}
        <Link className="vl-mobile-login" to={session ? session.dashboardPath : '/admin/login'}>{session ? 'Your workspace' : 'Log in'}</Link>
      </nav>
      <div className="vl-nav-actions">
        <Link className="vl-desktop-login" to={session ? session.dashboardPath : '/admin/login'}>{session ? 'Workspace' : 'Log in'}</Link>
        <StartLink session={session} compact>Create your event</StartLink>
        <button ref={menuButton} className="vl-menu-toggle" type="button" aria-label={open ? 'Close navigation' : 'Open navigation'} aria-expanded={open} aria-controls="landing-navigation" onClick={() => setOpen(!open)}><Icon icon={open ? 'lucide:x' : 'lucide:menu'} aria-hidden="true" /></button>
      </div>
    </div>
  </header>
}

function Hero({ session }) {
  return <section className="vl-hero vl-container" aria-labelledby="hero-title">
    <div className="vl-hero-copy">
      <p className="vl-eyebrow">Invitations and guest management for every occasion</p>
      <h1 id="hero-title">Big moments deserve <em>more than an invitation.</em></h1>
      <p className="vl-hero-description">Create beautiful invitations, manage your guests and bring your event together. From the first invitation to the final check-in.</p>
      <div className="vl-hero-actions">
        <StartLink session={session} />
        <SectionLink target="designs" className="vl-text-link">Explore invitation designs <Icon icon="lucide:arrow-down" aria-hidden="true" /></SectionLink>
      </div>
      <p className="vl-hero-note">From {naira(PLANS[0].price)} per event. No app for your guests to install.</p>
    </div>
    <HeroStage />
  </section>
}

function Occasions() {
  return <section className="vl-occasions" aria-labelledby="occasions-title">
    <div className="vl-container">
      <h2 id="occasions-title" className="vl-occasions-title">One place for every kind of celebration and gathering</h2>
      <ul className="vl-occasion-list">{OCCASIONS.map(([icon, label]) => <li key={label}><Icon icon={icon} aria-hidden="true" />{label}</li>)}</ul>
    </div>
  </section>
}

function Designs({ session }) {
  return <section id="designs" tabIndex={-1} className="vl-designs" aria-labelledby="designs-title">
    <div className="vl-container vl-section-heading">
      <div><p className="vl-eyebrow">88 designs, all on every plan</p><h2 id="designs-title">Start with a design that already <em>feels like the day.</em></h2></div>
      <p>Romantic, playful, formal or bold. Pick one, make the colours and lettering yours, add a photo or your own artwork, and it is ready to share.</p>
    </div>
    <ul className="vl-design-rail" aria-label="A few of the 88 invitation designs">{DESIGNS.map(([id, name, occasion]) => <li key={id}>
      <img src={designImage(id)} alt={`${name} invitation design, shown for a ${occasion.toLowerCase()}`} width="540" height="756" loading="lazy" decoding="async" />
      <p><strong>{name}</strong><span>{occasion}</span></p>
    </li>)}</ul>
    <div className="vl-container vl-designs-foot">
      <p>Shown with sample details. Every design works for every kind of event.</p>
      <StartLink session={session} quiet>Choose your design</StartLink>
    </div>
  </section>
}

function Openings() {
  return <section className="vl-openings vl-band" aria-labelledby="openings-title">
    <div className="vl-container vl-openings-grid">
      <div className="vl-openings-copy">
        <p className="vl-eyebrow">The moment they open it</p>
        <h2 id="openings-title">An invitation that <em>arrives</em>, not just a link.</h2>
        <p>Guests can break a wax seal on a classic envelope, slide a card from a modern sleeve, or watch a digital title reveal itself. It plays once per visit, never with sound, and anyone who prefers less motion goes straight to the invitation.</p>
        <ul className="vl-ticks">
          <li><Icon icon="lucide:mail" aria-hidden="true" />Classic and modern envelopes, with the guest’s name</li>
          <li><Icon icon="lucide:scan-line" aria-hidden="true" />A digital reveal for launches and conferences</li>
          <li><Icon icon="lucide:zap" aria-hidden="true" />Or open straight to the invitation</li>
        </ul>
      </div>
      <div className="vl-phones">
        <figure className="vl-phone is-back"><img src="/landing/screens/opening-classic-sealed.webp" alt="A sealed envelope with a wax seal, addressed especially for the guest" width="420" height="909" loading="lazy" decoding="async" /><figcaption>Sealed for each guest</figcaption></figure>
        <figure className="vl-phone is-front"><img src="/landing/screens/opening-classic-card.webp" alt="The opened wedding invitation with an RSVP button" width="420" height="909" loading="lazy" decoding="async" /><figcaption>Then the invitation</figcaption></figure>
        <figure className="vl-phone is-side"><img src="/landing/screens/opening-digital.webp" alt="A digital title reveal for a conference invitation" width="420" height="909" loading="lazy" decoding="async" /><figcaption>Digital reveal</figcaption></figure>
      </div>
    </div>
  </section>
}

const PERSONAL = [
  ['lucide:palette', 'Your colours and lettering', 'Every design comes in its own palettes, and any colour you choose works too.'],
  ['lucide:image', 'Photos and galleries', 'Add a photo to the invitation and a gallery for guests: 3, 10 or 25 photos by plan.'],
  ['lucide:music-2', 'Background music', 'Choose a soundtrack or upload your own on Plus and Pro. Guests press play themselves.'],
  ['lucide:list-checks', 'Everything guests ask', 'Agenda, FAQs, gift details and a wishes wall, on the same page as the invitation.'],
]

function Personal() {
  return <section className="vl-personal vl-container" aria-labelledby="personal-title">
    <div className="vl-section-heading"><div><p className="vl-eyebrow">Make it yours</p><h2 id="personal-title">The details that make it <em>unmistakably yours.</em></h2></div></div>
    <div className="vl-feature-grid">{PERSONAL.map(([icon, title, text]) => <article className="vl-feature" key={title}><Icon icon={icon} aria-hidden="true" /><h3>{title}</h3><p>{text}</p></article>)}</div>
  </section>
}

const STEPS = [
  ['Choose your occasion and design', 'Tell us what you are planning, pick a design and add the date, place and your words.'],
  ['Add your guests', 'One by one or from a spreadsheet. Each guest gets their own invitation link.'],
  ['Share on WhatsApp', 'Send each personal invitation from your own WhatsApp with the message already written, or let One-Send deliver them for you on Pro.'],
  ['Follow replies and welcome guests', 'Watch RSVPs arrive, then check guests in at the door with their QR pass.'],
]

function HowItWorks() {
  return <section id="how-it-works" tabIndex={-1} className="vl-how vl-container" aria-labelledby="how-title">
    <p className="vl-eyebrow">How VowLink works</p>
    <h2 id="how-title">From the first invitation <em>to the final check-in.</em></h2>
    <ol className="vl-steps">{STEPS.map(([title, text], index) => <li key={title}><span>0{index + 1}</span><h3>{title}</h3><p>{text}</p></li>)}</ol>
  </section>
}

function Showcase({ id, eyebrow, title, text, points, image, alt, flip = false, phone = false, children }) {
  return <section id={id} tabIndex={id ? -1 : undefined} className={`vl-showcase vl-container${flip ? ' is-flipped' : ''}`} aria-labelledby={`${eyebrow.replace(/\W+/g, '-').toLowerCase()}-title`}>
    <div className="vl-showcase-copy">
      <p className="vl-eyebrow">{eyebrow}</p>
      <h2 id={`${eyebrow.replace(/\W+/g, '-').toLowerCase()}-title`}>{title}</h2>
      <p>{text}</p>
      <ul className="vl-ticks">{points.map(([icon, label]) => <li key={label}><Icon icon={icon} aria-hidden="true" />{label}</li>)}</ul>
      {children}
    </div>
    <figure className={`vl-screen${phone ? ' is-phone' : ''}`}><img src={image} alt={alt} loading="lazy" decoding="async" width={phone ? 420 : 1100} height={phone ? 909 : 760} /></figure>
  </section>
}

function Pricing({ session }) {
  return <section id="pricing" tabIndex={-1} className="vl-pricing vl-band" aria-labelledby="pricing-title">
    <div className="vl-container">
      <div className="vl-section-heading"><div><p className="vl-eyebrow">Pricing</p><h2 id="pricing-title">One payment per event. <em>No subscription.</em></h2></div>
        <p>Choose by the size of your guest list. Upgrade whenever you need more room, and pay only the difference.</p></div>
      <ul className="vl-plans">{PLANS.map(plan => <li key={plan.tier} className={`vl-plan${plan.tier === 'plus' ? ' is-featured' : ''}`}>
        <h3>{plan.name}</h3>
        <p className="vl-plan-blurb">{plan.blurb}</p>
        <p className="vl-plan-price"><strong>{naira(plan.price)}</strong><span>per event</span></p>
        <ul>{plan.adds.map(line => <li key={line}><Icon icon="lucide:check" aria-hidden="true" />{line}</li>)}</ul>
      </li>)}</ul>
      <div className="vl-every-plan">
        <h3>Included on every plan</h3>
        <ul>{EVERY_PLAN.map(line => <li key={line}><Icon icon="lucide:check" aria-hidden="true" />{line}</li>)}</ul>
      </div>
      <div className="vl-pricing-foot">
        <p>Guest limits count people, including those coming with a guest. Prices are in Naira and paid once through Paystack. WhatsApp One-Send, where VowLink delivers invitations from its official WhatsApp Business number, needs Pro and credits bought separately.</p>
        <StartLink session={session} />
      </div>
    </div>
  </section>
}

function Vendors() {
  return <section className="vl-vendors vl-container" aria-labelledby="vendors-title">
    <div><p className="vl-eyebrow">Vendor marketplace</p><h2 id="vendors-title">Find the people who <em>make it happen.</em></h2>
      <p>Browse reviewed photographers, caterers, decorators, venues and more, and send them an enquiry from VowLink.</p></div>
    <Link to="/vendors" className="vl-button is-quiet">Browse vendors<Icon icon="lucide:arrow-up-right" aria-hidden="true" /></Link>
  </section>
}

function Questions() {
  return <section id="questions" tabIndex={-1} className="vl-faq vl-container" aria-labelledby="faq-title">
    <div><p className="vl-eyebrow">Questions</p><h2 id="faq-title">Good to know <em>before you begin.</em></h2>
      <p>Still wondering about something? Write to <a href="mailto:hello@vowlink.co">hello@vowlink.co</a>.</p></div>
    <div className="vl-faq-list">{FAQ.map(([question, answer]) => <details key={question}><summary>{question}<Icon icon="lucide:plus" aria-hidden="true" /></summary><p>{answer}</p></details>)}</div>
  </section>
}

function FinalCall({ session }) {
  return <section className="vl-final vl-container" aria-labelledby="final-title">
    <img src="/vowlink-mark.webp" alt="" width="64" height="64" loading="lazy" />
    <h2 id="final-title">Your guests are waiting <em>to hear from you.</em></h2>
    <p>Set up your event in minutes. You only pay when you are ready to share it.</p>
    <StartLink session={session} />
    {!session && <p className="vl-login-note">Already have an account? <Link to="/admin/login">Log in</Link></p>}
  </section>
}

export default function LandingPage() {
  const session = useMemo(() => getStoredSession(), [])
  return <div className="vl-landing"><a className="vl-skip" href="#main-content">Skip to content</a><LandingNav session={session} />
    <main id="main-content" tabIndex={-1}>
      <Hero session={session} />
      <Occasions />
      <Designs session={session} />
      <Openings />
      <Personal />
      <HowItWorks />
      <Showcase eyebrow="Guests and RSVP" title={<>Every guest, every reply, <em>in one list.</em></>}
        text="Each guest gets a personal link that knows who they are and how many people they may bring. Replies arrive as they happen, so you always know who is coming."
        points={[['lucide:users-round', 'Groups, categories and party sizes'], ['lucide:file-spreadsheet', 'Import and export your list as a spreadsheet'], ['lucide:gauge', 'A live count against your plan’s limit']]}
        image="/landing/screens/guests.webp" alt="The VowLink guest list showing replies, party sizes and a people count against the plan limit" />
      <Showcase flip eyebrow="WhatsApp invitations" title={<>Invite people where they <em>already are.</em></>}
        text="Two ways to send. On every plan, VowLink prepares each guest’s personalised message and link for you to share through your own WhatsApp. With Pro and WhatsApp credits, One-Send delivers them to the guests you select from VowLink’s official WhatsApp Business number, with no need to message anyone yourself."
        points={[['ri:whatsapp-line', 'Manual sharing: from your own WhatsApp, on every plan'], ['lucide:send', 'One-Send: sent by VowLink’s WhatsApp Business number, on Pro with credits bought separately'], ['lucide:badge-check', 'One-Send credits are only used when WhatsApp accepts a message']]}
        image="/landing/screens/whatsapp.webp" alt="The WhatsApp invitations page explaining One-Send and manual sharing" />
      <Showcase id="event-day" phone eyebrow="On the day" title={<>A calm welcome <em>at the door.</em></>}
        text="Every confirmed guest gets a QR pass. Scan it from your phone in check-in mode, or give your ushers a PIN so they can scan from theirs. Attendance updates for everyone as guests arrive."
        points={[['lucide:qr-code', 'QR passes, scanned once and recorded once'], ['lucide:search', 'Organizer guest search, manual check-in and undo on Plus'], ['lucide:user-check', 'Usher PIN access on Plus; usher guest search on Pro'], ['lucide:armchair', 'Tables and seating plans on Pro']]}
        image="/landing/screens/checkin-phone.webp" alt="Check-in mode on a phone with the attendance count and a button to scan entry passes" />
      <Pricing session={session} />
      {vendorMarketplaceEnabled && <Vendors />}
      <Questions />
      <FinalCall session={session} />
    </main>
    <LandingFooter session={session} />
  </div>
}
