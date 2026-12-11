// The transparent gold intertwined-heart logo. public/vowlink-mark.{webp,png}
// is a square crop of the original public/vowlink-logo.png (a wide social card
// with the heart centred); the original is unchanged.
export default function BrandMark({ size = 40, className = '' }) {
  return <span className={`brand-mark ${className}`.trim()} style={{ '--mark-size': `${size}px` }} aria-hidden="true">
    <picture>
      <source srcSet="/vowlink-mark.webp" type="image/webp" />
      <img src="/vowlink-mark.png" alt="" width="512" height="512" decoding="async" />
    </picture>
  </span>
}
