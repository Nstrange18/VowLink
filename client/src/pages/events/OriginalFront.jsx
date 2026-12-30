// The face of an original wedding design: its painted background or animated theme, with
// the words in its own safe area and text colours, as on the original dashboard.
import { getTemplateLayout } from '../../utils/templateLayouts'
import { templateOf } from './invitationTemplates'
import ThemeOrnaments from '../../components/invitation/ThemeOrnaments'
import FrameBorder from '../../components/invitation/FrameBorder'
import './originalFronts.css'

// The original card is 608 pixels wide; this face is measured in 540ths.
const toU = px => `calc(${(px * 540 / 608).toFixed(1)} * var(--u))`

// Stars and leaves are drawn as plain shapes, so the downloaded image matches the screen.
function ThemeArt({ theme, colour, own, frame }) {
  // The original Floral and Minimalist cards: their corner ornaments, in the couple's colour
  // when one is picked and in the original colours otherwise.
  if (theme === 'floral' || theme === 'minimalist') return <div className="orig-theme is-paper" aria-hidden="true">
    {frame && <FrameBorder frameBorder={frame} />}<ThemeOrnaments theme={theme} pri={colour} sec={colour} ter={colour} isFreeUser={own} />
  </div>
  if (theme === 'stardust') return <div className="orig-theme is-stardust" aria-hidden="true">
    <span className="orig-glow is-a" /><span className="orig-glow is-b" />
    {[[9, 8, 1], [78, 30, 0.8], [18, 64, 1.2], [84, 80, 1], [50, 12, 0.6], [30, 40, 0.7], [66, 58, 0.9], [12, 90, 0.6], [92, 52, 0.7]].map(([x, y, s], i) => <i key={i} className="orig-star" style={{ left: `${x}%`, top: `${y}%`, '--s': s, '--d': `${-i * 0.7}s` }} />)}
  </div>
  if (theme === 'forest') return <div className="orig-theme is-forest" aria-hidden="true">
    <svg className="orig-vine" viewBox="0 0 100 20" preserveAspectRatio="none" focusable="false">
      <path d="M0,0 Q10,8 20,2 Q30,12 40,4 Q50,15 60,3 Q70,12 80,2 Q90,10 100,0" fill="none" stroke="#d4af37" strokeWidth="1.2" />
      {[[10, 5, 2, '#f5d68f'], [28, 7, 2.5, '#d4af37'], [48, 9, 2.2, '#f5d68f'], [68, 8, 2, '#d4af37'], [88, 6, 1.8, '#f5d68f']].map(([cx, cy, r, fill]) => <circle key={cx} cx={cx} cy={cy} r={r} fill={fill} />)}
    </svg>
    {[[25, 6], [66, 11], [86, 18], [14, 82], [80, 88]].map(([x, y], i) => <svg key={i} className="orig-leaf" style={{ left: `${x}%`, top: `${y}%`, '--d': `${-i * 1.3}s` }} viewBox="0 0 24 24" focusable="false"><path d="M17 8C8 10 5.9 16.2 3.8 21.3l1.9.7.9-2.3c.5.2 1 .3 1.4.3C19 20 22 3 22 3c-1 2-8 2.3-13 3.3S2 11.5 2 13.5 3.8 17.3 3.8 17.3C7 8 17 8 17 8Z" fill={i % 2 ? '#d4af37' : '#f5d68f'} /></svg>)}
  </div>
  return null
}

export default function OriginalFront({ template, facts, size, lifecycle, accent }) {
  const entry = templateOf(template)
  const { theme, background, dark, colours, shadow } = entry.original
  const layout = getTemplateLayout(theme, background)
  // An accent the organizer picked colours the rules; left as it came, the original colours stay.
  const rule = accent && accent.toLowerCase() !== entry.preset.accent ? accent : colours.divider
  // Each original sets its words in its own alignment (some sit to the left of their flowers).
  const align = layout.layoutConfig?.blocks?.coupleNames?.align || layout.align || 'center'
  const style = {
    '--o-title': colours.title, '--o-sub': colours.subtitle, '--o-names': colours.coupleNames, '--o-details': colours.details,
    '--name': size, '--o-rule': rule, textAlign: align, alignItems: align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center', '--o-shadow': shadow,
    paddingTop: toU(layout.pt), paddingBottom: toU(layout.pb), paddingLeft: toU(layout.pl), paddingRight: toU(layout.pr),
  }
  return <div className="invite-front"><div className={`front-face is-original theme-${theme}${dark ? ' is-dark' : ''}`} style={style}>
    <div className="front-art">{background ? <img className="art-painted" src={encodeURI(background)} alt="" decoding="async" /> : <ThemeArt theme={theme} colour={rule} own={rule === colours.divider} frame={layout.frameBorder} />}</div>
    <p className="f-kind"><span>{facts.eyebrow}</span></p>
    <span className="orig-rule" aria-hidden="true" />
    <div className="f-title">
      <h2 className={`card-names f-names${facts.couple ? ' is-couple' : ''}`}>{facts.couple
        ? <><span>{facts.names[0]}</span><i aria-hidden="true">&amp;</i><span className="sr-only"> and </span><span>{facts.names[1]}</span></>
        : <span>{facts.names[0]}</span>}</h2>
      {facts.line && <p className="f-line">{facts.line}</p>}
    </div>
    <span className="orig-rule is-second" aria-hidden="true" />
    <div className="f-foot">
      {facts.undated ? <p className="f-date is-open"><b>{lifecycle?.dateToBeAnnounced ? 'New date to be announced' : 'Date to be announced'}</b></p>
        : <p className="f-date"><span className="sr-only">{facts.weekday} {facts.date}{facts.time && `, ${facts.time}`}</span>
          <span aria-hidden="true">{facts.weekday}, {facts.day} {facts.month} {facts.year}</span>{facts.time && <span aria-hidden="true" className="d-time">{facts.time}</span>}</p>}
      <p className="f-place"><strong>{facts.place}</strong>{facts.address && <span>{facts.address}</span>}</p>
    </div>
  </div></div>
}
