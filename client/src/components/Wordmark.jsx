// The VowLink name as the logo: Cormorant Garamond SemiBold (option B).
// Size is inherited; places that sit in the sans-serif UI scale it up in CSS.
export default function Wordmark({ className = '' }) {
  return <span className={`vl-wordmark ${className}`.trim()}>VowLink</span>
}
