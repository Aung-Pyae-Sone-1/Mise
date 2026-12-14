// The Mise logo: four tiles in a neat grid, one of them a basil leaf. "Everything
// in its place", the meaning of mise en place.
//
// It takes its colours from where it sits, so it follows every colour theme and
// light or dark (globals.css): the tiles use the text colour, the leaf uses
// --logo-leaf, and the leaf's vein is cut out in --logo-cut (the background).
// Wrap it in .logo-on-bar (the top bar) or .logo-on-page (a page background).
// The fixed-colour versions for the browser tab and the phone are app/icon.svg
// and app/apple-icon.png.
export function LogoMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" className={className} style={{ flexShrink: 0 }}>
      <rect x="5" y="5" width="24" height="24" rx="6" fill="currentColor" />
      <rect x="5" y="35" width="24" height="24" rx="6" fill="currentColor" />
      <rect x="35" y="35" width="24" height="24" rx="6" fill="currentColor" />
      <path d="M36 28C36 14 44 6 58 6C58 20 50 28 36 28Z" style={{ fill: "var(--logo-leaf, currentColor)" }} />
      <path
        d="M38.5 25.5L51 13"
        style={{ stroke: "var(--logo-cut, transparent)" }}
        strokeWidth="2.2"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  );
}
