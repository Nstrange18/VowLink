// The subtle "Made with VowLink" footer at the foot of a guest page. Shown by default on new
// invitations; organizers on any paid plan can hide it. It never covers the invitation itself.
import "./madeWithVowLink.css";

export default function MadeWithVowLink({ className = "" }) {
  return <footer className={`made-with-vowlink ${className}`.trim()}>
    <a href="/" target="_blank" rel="noopener">
      <img src="/vowlink-mark.webp" alt="" width="14" height="14" />
      <span>Made with VowLink</span>
    </a>
  </footer>;
}
