import Wordmark from '../components/Wordmark'
import { Link } from 'react-router-dom'
import { Icon } from '@iconify/react'

const pages = {
  features: {
    eyebrow: 'Features',
    title: 'Everything between “You’re invited” and “Welcome in”',
    description: 'VowLink brings together beautiful invitations, personal guest links, RSVPs, WhatsApp sharing and check-in for weddings, birthdays, conferences and every occasion.',
    primary: 'Create your event',
    secondary: 'See pricing',
    secondaryTo: '/pricing',
    sections: [
      ['Personal guest links', 'Every guest gets their own invitation page with their name, your message and the number of people they may bring.'],
      ['RSVPs as they happen', 'See who is attending, who declined and who has not replied yet, with a live count of people against your plan.'],
      ['WhatsApp sharing and One-Send', 'On every plan, VowLink prepares each guest’s personalised message and link for you to share through your own WhatsApp. With Pro and purchased credits, One-Send delivers invitations to the guests you select from VowLink’s official WhatsApp Business number.'],
      ['Designs and openings', 'Choose from 88 designs, make them yours with colours, lettering, photos or your own artwork, and open them with an envelope or a digital reveal.'],
      ['The guest page', 'Agenda, FAQs, gallery, gift details and a wishes wall sit on the same page as the invitation. Plus and Pro add background music.'],
      ['Check-in on the day', 'QR passes for every guest. On Plus and Pro, check guests in from your phone or give ushers a PIN to scan from theirs. Pro adds usher guest search and seating.'],
    ],
  },
  pricing: {
    eyebrow: 'Pricing',
    title: 'One payment per event, chosen by the size of your guest list',
    description: 'Classic ₦1,500 for up to 20 people, Plus ₦2,000 for up to 100, and Pro ₦5,000 for up to 500. Every plan includes all 88 designs, invitation openings, RSVPs, guest CSV import and export, and manual WhatsApp sharing from your own WhatsApp. One-Send, where VowLink delivers invitations for you, needs Pro and credits bought separately.',
    primary: 'Create your event',
    secondary: 'See features',
    secondaryTo: '/features',
    sections: [
      ['Classic · ₦1,500', 'Up to 20 people and 3 gallery photos, with every design, opening and guest tool included on all plans.'],
      ['Plus · ₦2,000', 'Up to 100 people and 10 gallery photos, background music, organizer check-in with guest search, manual check-in and usher QR scanning with a PIN.'],
      ['Pro · ₦5,000', 'Up to 500 people and 25 gallery photos, everything in Plus, usher guest search, seating plans and WhatsApp One-Send, which delivers invitations from VowLink’s official WhatsApp Business number (credits sold separately).'],
    ],
  },
  templates: {
    eyebrow: 'Designs',
    title: '88 invitation designs, every one on every plan',
    description: 'Romantic, playful, formal or bold designs for weddings, birthdays, graduations, dinners, conferences and anything else you are planning. Every design works for every kind of event.',
    primary: 'Create your event',
    secondary: 'See features',
    secondaryTo: '/features',
    sections: [
      ['Made for the occasion', 'Designs for celebrations, gatherings, faith and community events, and professional occasions, with recommendations for the event you are planning.'],
      ['Yours in a few minutes', 'Change the colours and lettering, add a photo, or upload your own finished artwork instead.'],
      ['A memorable opening', 'Guests open your invitation from a classic or modern envelope, a digital reveal, or straight to the card.'],
    ],
  },
}

const MarketingPage = ({ page }) => {
  const content = pages[page] || pages.features

  return (
    <div className="min-h-screen bg-[#070A13] text-white">
      <header className="border-b border-white/5 px-6 py-5">
        <div className="mx-auto flex max-w-6xl items-center justify-between">
          <Link to="/" className="flex items-center gap-2">
            <img src="/vowlink-mark.webp" alt="" className="h-8 w-8 object-contain" />
            <Wordmark className="text-2xl text-white" />
          </Link>
          <nav className="hidden items-center gap-6 text-xs uppercase tracking-[0.22em] text-white/50 sm:flex">
            <Link to="/features" className="hover:text-[#D8B76A]">Features</Link>
            <Link to="/templates" className="hover:text-[#D8B76A]">Templates</Link>
            <Link to="/pricing" className="hover:text-[#D8B76A]">Pricing</Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="px-6 py-20 sm:py-28">
          <div className="mx-auto max-w-4xl">
            <p className="mb-5 text-xs uppercase tracking-[0.4em] text-[#D8B76A]">{content.eyebrow}</p>
            <h1 className="font-serif text-4xl leading-tight text-white sm:text-6xl">{content.title}</h1>
            <p className="mt-6 max-w-2xl text-base leading-relaxed text-white/60">{content.description}</p>
            <div className="mt-10 flex flex-col gap-3 sm:flex-row">
              <Link to="/signup" className="rounded-full bg-linear-to-r from-[#D8B76A] to-[#F2D894] px-8 py-3 text-center text-xs font-bold uppercase tracking-widest text-[#070A13]">
                {content.primary}
              </Link>
              <Link to={content.secondaryTo} className="rounded-full border border-white/15 px-8 py-3 text-center text-xs font-semibold uppercase tracking-widest text-white/75">
                {content.secondary}
              </Link>
            </div>
          </div>
        </section>

        <section className="border-y border-white/5 bg-[#0D1220]/50 px-6 py-16">
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-5 md:grid-cols-3">
            {content.sections.map(([title, text]) => (
              <article key={title} className="rounded-2xl border border-white/10 bg-[#070A13]/70 p-6">
                <Icon icon="lucide:sparkles" className="mb-4 h-5 w-5 text-[#D8B76A]" />
                <h2 className="font-serif text-2xl text-white">{title}</h2>
                <p className="mt-3 text-sm leading-relaxed text-white/55">{text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="px-6 py-20 text-center">
          <h2 className="font-serif text-3xl text-white sm:text-4xl">Ready when your guests are</h2>
          <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-white/50">
            Set up your event, preview exactly what guests will see, and pay only when you are ready to share it.
          </p>
          <Link to="/signup" className="mt-8 inline-block rounded-full bg-[#D8B76A] px-10 py-4 text-xs font-bold uppercase tracking-widest text-[#070A13]">
            Create your event
          </Link>
        </section>
      </main>

      <footer className="border-t border-white/10 px-6 py-8">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 text-sm text-white/45 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} VowLink. All rights reserved.</p>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            <Link to="/privacy" className="transition hover:text-[#D8B76A]">Privacy Policy</Link>
            <Link to="/terms" className="transition hover:text-[#D8B76A]">Terms of Service</Link>
          </div>
        </div>
      </footer>
    </div>
  )
}

export default MarketingPage
