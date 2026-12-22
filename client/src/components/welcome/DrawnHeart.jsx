import { useId } from 'react'

// The original VowLink mark, uncovered along its own gold line. The line below only
// masks the artwork; nothing about the logo itself is redrawn.
const LINE = 'M138 418C146 422 168 426 185 440C202 454 221 485 240 500C259 515 280 531 300 532C320 533 349 520 362 505C375 490 384 463 378 440C372 417 344 389 325 365C306 341 275 319 262 295C250 271 243 248 250 220C257 192 277 150 305 125C333 100 384 70 420 68C456 66 499 92 520 115C541 138 551 173 548 205C545 238 525 274 500 310C475 346 426 391 400 420C374 449 362 469 345 482C328 495 316 500 300 498C284 496 268 486 250 470C232 455 215 433 190 405C165 378 123 339 100 305C77 271 52 233 50 200C48 167 68 127 90 105C112 83 151 67 180 68C209 69 241 92 262 110C283 128 303 153 308 175C313 197 295 229 292 240'
export default function DrawnHeart({ className = '' }) {
  const id = useId()
  return <svg className={`drawn-heart ${className}`.trim()} viewBox="0 0 600 600" aria-hidden="true">
    <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="600" height="600">
      <path className="drawn-heart-line" d={LINE} pathLength="1" />
    </mask>
    <image href="/vowlink-mark.webp" width="600" height="600" mask={`url(#${id})`} />
    <image className="drawn-heart-whole" href="/vowlink-mark.webp" width="600" height="600" />
  </svg>
}
