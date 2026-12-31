import { useState } from 'react'
import { eventNames, formatEventDate, placeLabel, initials } from './eventFormat'
import { formatEventTime } from './eventTime'
import { eventMeta, typeLabel } from './eventCatalog'
import InvitationFrontArt, { EditorialPlate } from './InvitationFrontArt'
import { LibraryExtras } from './InvitationFrontArtLibrary'
import { Wave3Extras } from './InvitationFrontArtWave3'
import { headlineSize, templateOf } from './invitationTemplates'
import OriginalFront from './OriginalFront'
import './invitationRich.css'
import '@fontsource/pinyon-script/400.css'
import '@fontsource/playfair-display/400.css'
import '@fontsource/playfair-display/400-italic.css'
import '@fontsource/playfair-display-sc/400.css'
import '@fontsource/chonburi/400.css'
import '@fontsource/bangers/400.css'
import '@fontsource/unbounded/600.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/newsreader/400.css'
import '@fontsource/newsreader/400-italic.css'
import '@fontsource/yeseva-one/400.css'
// The site's own lettering, served by VowLink so invitations never depend on another site.
import '@fontsource/jost/300.css'
import '@fontsource/jost/400.css'
import '@fontsource/jost/500.css'
import '@fontsource/jost/600.css'
import '@fontsource/cormorant-garamond/400.css'
import '@fontsource/cormorant-garamond/500.css'
import '@fontsource/cormorant-garamond/600.css'
import '@fontsource/cormorant-garamond/400-italic.css'
import '@fontsource/dancing-script/500.css'
import '@fontsource/dancing-script/600.css'
import '@fontsource/dancing-script/700.css'
// The second wave of designs (all open-licence faces, served by VowLink).
import '@fontsource/instrument-serif/400.css'
import '@fontsource/instrument-serif/400-italic.css'
import '@fontsource/dm-serif-display/400.css'
import '@fontsource/big-shoulders-display/800'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/600.css'
import '@fontsource/fraunces/500.css'
import '@fontsource/fraunces/500-italic.css'
import '@fontsource/archivo-black/400.css'
import '@fontsource/caveat/500.css'
import '@fontsource/caveat/700.css'
import '@fontsource/syne/700.css'
import '@fontsource/bricolage-grotesque/500.css'
import '@fontsource/bricolage-grotesque/700.css'
import '@fontsource/bricolage-grotesque/800.css'
import '@fontsource/space-grotesk/400.css'
import '@fontsource/space-grotesk/500.css'
import '@fontsource/space-grotesk/600.css'
import '@fontsource/chakra-petch/600.css'
import '@fontsource/chakra-petch/700.css'
// The third wave.
import '@fontsource/cinzel/600.css'
import '@fontsource/pixelify-sans/500.css'
import '@fontsource/pixelify-sans/600.css'
import '@fontsource/pixelify-sans/700.css'
import './invitationFronts.css'
import './invitationFrontsLibrary.css'
import './invitationFrontsWave3.css'

// What an invitation says, separate from how a design arranges it.
function factsOf(event, lifecycle) {
  const couple = event.type === 'wedding' && eventNames(event).length === 2
  const person = event.type === 'birthday' || Boolean(event.host?.honoreeName)
  const at = event.shared.eventDate ? new Date(`${event.shared.eventDate}T12:00:00Z`) : null
  const part = options => (at ? new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' }).format(at) : '')
  const line = couple || person ? event.shared.title : event.host?.hostName ? `Hosted by ${event.host.hostName}` : ''
  const said = value => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  const names = couple ? eventNames(event) : [(person ? eventNames(event)[0] : event.shared.title) || eventNames(event)[0] || 'Your event']
  return {
    couple, names,
    undated: Boolean(lifecycle?.dateToBeAnnounced) || !at,
    eyebrow: event.type === 'custom' ? typeLabel(event) : eventMeta(event.type).eyebrow,
    // A title that only repeats the names is not printed twice.
    line: said(line) === said(names.join('')) ? '' : line,
    weekday: part({ weekday: 'long' }), day: part({ day: 'numeric' }), month: part({ month: 'long' }), year: part({ year: 'numeric' }),
    time: event.shared.startTime ? formatEventTime(event.shared.startTime) : '', date: formatEventDate(event.shared.eventDate),
    place: placeLabel(event.shared), address: event.shared.locationState === 'specified' ? event.shared.locationAddress || '' : '',
  }
}
// Designs that stack a couple inside one headline box, rather than giving each name its own.
const STACKED = ['golden-hour', 'pop-art', 'neon-grid', 'corporate-editorial', 'photo-story', 'artwork',
  'signature-line', 'paper-cut', 'ticket', 'terrazzo', 'bauhaus', 'postcard', 'aurora', 'big-date', 'terminal', 'circuit', 'blueprint', 'keynote',
  'pressed-botanical', 'deco-fan', 'lace-medallion', 'starlit', 'icing-drip', 'mirror-ball', 'pixel-party', 'adire-indigo', 'coral-beads', 'cap-toss', 'yearbook', 'orbit']
function sizeOf(template, facts) {
  const { fit } = templateOf(template).front
  const height = STACKED.includes(template) ? (facts.couple ? fit.height / 2.5 : fit.height) : facts.couple ? fit.height : fit.height * 2.2
  return Math.min(...facts.names.map(name => headlineSize(name, { ...fit, height })))
}

// The face of a design: the part that looks like a printed invitation. The gallery,
// editor, guest page and downloaded image all render exactly this.
export default function InvitationFront({ event, settings, lifecycle }) {
  const url = settings.photo?.url
  const [broken, setBroken] = useState('')
  // A picture that cannot load never leaves a hole: the design falls back to its own art.
  const photo = url && broken !== url && settings.photoPlacement !== 'backdrop' ? url : ''
  const { template } = settings
  const facts = factsOf(event, lifecycle)
  // Original wedding designs show their original artwork; the photo appears on the guest page.
  if (templateOf(template).original) return <OriginalFront template={template} facts={facts} size={sizeOf(template, facts)} lifecycle={lifecycle} accent={settings?.accent} />
  // no-referrer keeps private guest links out of image requests.
  const picture = photo && <img src={photo} alt={template === 'artwork' ? `Invitation artwork for ${event.shared.title}` : ''} referrerPolicy="no-referrer" decoding="async" data-no-fallback onError={() => setBroken(photo)} />
  if (template === 'artwork' && photo) return <div className="invite-front is-artwork">{picture}</div>
  return <div className="invite-front"><div className={`front-face${photo ? ' with-photo' : ''}`} style={{ '--name': sizeOf(template, facts) }}>
    <InvitationFrontArt template={template} accent={settings.accent} photo={photo} />
    {picture && <figure className="f-photo">{picture}</figure>}
    {!picture && ['royal-heritage', 'heritage-patterns'].includes(template) && <span className={`f-crest${facts.couple ? ' is-couple' : ''}`} aria-hidden="true">{facts.couple ? initials(event) : facts.names[0].trim()[0]}</span>}
    {!picture && template === 'corporate-editorial' && <EditorialPlate />}
    <LibraryExtras template={template} facts={facts} />
    <Wave3Extras template={template} facts={facts} />
    <p className="f-kind"><span>{facts.eyebrow}</span></p>
    <div className="f-title">
      <h2 className={`card-names f-names${facts.couple ? ' is-couple' : ''}`}>{facts.couple
        ? <><span>{facts.names[0]}</span><i aria-hidden="true">&amp;</i><span className="sr-only"> and </span><span>{facts.names[1]}</span></>
        : <span>{facts.names[0]}</span>}</h2>
      {facts.line && <p className="f-line">{facts.line}</p>}
    </div>
    <div className="f-foot">
      {facts.undated ? <p className="f-date is-open"><b>{lifecycle?.dateToBeAnnounced ? 'New date to be announced' : 'Date to be announced'}</b></p>
        : <p className="f-date"><span className="sr-only">{facts.weekday} {facts.date}{facts.time && `, ${facts.time}`}</span>
          <span aria-hidden="true" className="d-weekday">{facts.weekday}</span><b aria-hidden="true" className="d-day">{facts.day}</b><span aria-hidden="true" className="d-month">{facts.month}</span><span aria-hidden="true" className="d-year">{facts.year}</span>{facts.time && <span aria-hidden="true" className="d-time">{facts.time}</span>}</p>}
      <p className="f-place"><strong>{facts.place}</strong>{facts.address && <span>{facts.address}</span>}</p>
    </div>
  </div></div>
}
