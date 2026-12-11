// The 3D gold intertwined-heart logo. public/vowlink-mark.{webp,png} is a
// cleaned (stray specks removed), square 512px crop of public/vowlink-logo2;
// the original is unchanged.
export default function BrandMark({ size = 40, className = '' }) {
  return <span className={`brand-mark ${className}`.trim()} style={{ '--mark-size': `${size}px` }} aria-hidden="true">
    <picture>
      <source srcSet="/vowlink-mark.webp" type="image/webp" />
      <img src="/vowlink-mark.png" alt="" width="512" height="512" decoding="async" />
    </picture>
  </span>
}
