import { scheduleShort, scheduleTitle } from './eventCatalog'
import { useState } from 'react'
import FAQSection from '../../components/invitation/FAQSection'
import { WISHES_PAGE_SIZE } from '../../utils/invitationWishes'
import { SchedulePreviewList } from './EventScheduleList'
import { formatEventDate, formatWeekday, timezoneCity } from './eventFormat'
import { entryUrl, useQrImage } from './eventQr'

// Guest-facing Phase 4B sections for /event-invite/:token. Every section is
// omitted when the organizer has not provided content for it.
function Gallery({ photos, type }) {
  const [index, setIndex] = useState(0)
  if (!photos.length) return null
  const current = Math.min(index, photos.length - 1)
  return <section className="event-public-section" aria-label="Gallery">
    <h2>{type === 'wedding' ? 'Our story in pictures' : type === 'birthday' ? 'Moments to celebrate' : 'Highlights'}</h2>
    <figure className="event-gallery-stage"><img src={photos[current].url} alt={`Gallery photo ${current + 1} of ${photos.length}`} /></figure>
    {photos.length > 1 && <div className="event-gallery-controls">
      <button type="button" onClick={() => setIndex((current - 1 + photos.length) % photos.length)} aria-label="Previous photo">‹</button>
      <span aria-live="polite">{current + 1} / {photos.length}</span>
      <button type="button" onClick={() => setIndex((current + 1) % photos.length)} aria-label="Next photo">›</button>
    </div>}
  </section>
}
function Wishes({ wishes }) {
  const [visible, setVisible] = useState(WISHES_PAGE_SIZE)
  if (!wishes?.length) return null
  return <section className="event-public-section" aria-label="Wish wall">
    <h2>Wish wall</h2>
    <ul className="event-wish-wall">{wishes.slice(0, visible).map((wish, index) => <li key={`${wish.guestName}-${index}`}><p>“{wish.message}”</p><span>{wish.guestName}</span></li>)}</ul>
    {wishes.length > visible && <button type="button" onClick={() => setVisible(value => value + WISHES_PAGE_SIZE)}>Show more wishes</button>}
  </section>
}
function EntryPass({ entry, guestName }) {
  const image = useQrImage(entry?.token ? entryUrl(entry.token) : '')
  if (!entry) return null
  return <section className="event-public-section event-entry-pass" aria-label="Your entry pass">
    <h2>Your entry pass</h2>
    <p className="event-muted">{entry.checkedIn ? 'You have been checked in. Enjoy the celebration!' : 'Show this QR code at the entrance. It is unique to your invitation, so please do not share it.'}</p>
    {image ? <img src={image} alt={`Entry QR code for ${guestName}`} width="200" height="200" /> : <p role="status">Preparing your QR code…</p>}
    {image && <a className="event-secondary" href={image} download="entry-pass.png">Save entry pass</a>}
  </section>
}
export default function EventPublicSections({ data }) {
  const content = data.content
  if (!content) return null
  return <div className="event-public-sections">
    <EntryPass entry={data.entry} guestName={data.guest.guestName} />
    {content.schedule?.length > 0 && <section className="event-public-section event-schedule-section" aria-label={scheduleShort(data.event.type)}><h2>{data.event.type === 'wedding' ? 'Order of the day' : scheduleTitle(data.event.type)}</h2>
      <p className="schedule-when">{data.event.shared.eventDate && `${formatWeekday(data.event.shared.eventDate)} ${formatEventDate(data.event.shared.eventDate)}, `}{timezoneCity(data.event.shared.timezone)} time</p>
      <SchedulePreviewList items={content.schedule} /></section>}
    <Gallery photos={content.gallery || []} type={data.event.type} />
    {content.faq && <FAQSection variant="event" title="Questions & answers" faq={{ enabled: true, items: content.faq.items }} />}
    {content.gifts && <section className="event-public-section" aria-label="Gifts"><h2>Gifts</h2>{content.gifts.note && <p className="event-gift-note">{content.gifts.note}</p>}
      {content.gifts.accountNumber && <dl className="event-gift-account"><div><dt>Bank</dt><dd>{content.gifts.bankName}</dd></div><div><dt>Account name</dt><dd>{content.gifts.accountName}</dd></div><div><dt>Account number</dt><dd>{content.gifts.accountNumber}</dd></div></dl>}</section>}
    <Wishes wishes={content.wishes} />
  </div>
}
