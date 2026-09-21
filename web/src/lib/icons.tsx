// Custom glyphs the icon library doesn't carry (brand marks, the nest) plus a
// platform matcher. Everything else uses lucide-react directly.

export function NestSvg({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 200 120" role="img" aria-label="A nest with two eggs and a play button" className={className}>
      <ellipse cx="86" cy="52" rx="13" ry="17" fill="var(--nx-accent)" transform="rotate(-8 86 52)" />
      <ellipse cx="113" cy="55" rx="11.5" ry="15.5" fill="var(--nx-muted)" transform="rotate(7 113 55)" />
      <path d="M18 58 C 40 108, 160 108, 182 58" fill="none" stroke="var(--nx-twig1)" strokeWidth="9" strokeLinecap="round" />
      <path d="M34 64 C 55 100, 145 100, 166 64" fill="none" stroke="var(--nx-twig2)" strokeWidth="7" strokeLinecap="round" />
      <path d="M52 70 C 70 94, 130 94, 148 70" fill="none" stroke="var(--nx-twig3)" strokeWidth="5" strokeLinecap="round" />
      <path d="M18 58 l -12 -7 M30 70 l -13 -3 M182 58 l 12 -7 M170 70 l 13 -3" fill="none" stroke="var(--nx-twig1)" strokeWidth="3" strokeLinecap="round" />
      <circle cx="118" cy="74" r="13.5" fill="var(--nx-accent)" stroke="var(--nx-bg)" strokeWidth="3.5" />
      <path d="M114.5 68.3 L114.5 79.7 L124.2 74 Z" fill="var(--nx-bg)" stroke="var(--nx-bg)" strokeWidth="2.2" strokeLinejoin="round" />
    </svg>
  )
}

// The wordmark: "Nest" in the UI face (Geist, the topbar's own font) beside the
// X mark, an accent stroke over a muted one, the nest's layered twigs in two
// lines. The X alone is the favicon. Sized by the .wordmark rules in anatomy.css.
export function XMarkSvg({ className }: { className?: string }) {
  return (
    <svg viewBox="12 12 40 40" width="40" height="40" preserveAspectRatio="xMidYMid meet" aria-hidden="true" className={className}>
      <path d="M47.58 16.42 L16.42 47.58" stroke="var(--nx-muted)" strokeWidth="4.94" strokeLinecap="round" fill="none" />
      <path d="M16.42 16.42 L47.58 47.58" stroke="var(--nx-accent)" strokeWidth="7.60" strokeLinecap="round" fill="none" />
    </svg>
  )
}

export function Wordmark() {
  return (
    <>
      <span className="wordmark-text">Nest</span>
      <XMarkSvg />
    </>
  )
}

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as any

export const PLATFORM_ICONS: Record<string, () => any> = {
  windows: () => (
    <svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 3h8.5v8.5H3zM12.5 3H21v8.5h-8.5zM3 12.5h8.5V21H3zM12.5 12.5H21V21h-8.5z" /></svg>
  ),
  apple: () => (
    <svg viewBox="0 0 24 24" fill="currentColor"><path d="M15.8 13.2c0-2.4 2-3.6 2.1-3.7-1.1-1.7-2.9-1.9-3.5-1.9-1.5-.2-2.9.9-3.7.9-.8 0-1.9-.9-3.2-.8-1.6 0-3.1 1-4 2.4-1.7 3-.4 7.3 1.2 9.7.8 1.2 1.8 2.5 3.1 2.4 1.2-.1 1.7-.8 3.2-.8s1.9.8 3.2.8c1.3 0 2.2-1.2 3-2.4.9-1.4 1.3-2.7 1.3-2.8-.1 0-2.6-1-2.7-3.8z" /><path d="M13.7 5.8c.7-.8 1.1-2 1-3.1-1 0-2.2.7-2.9 1.5-.6.7-1.2 1.9-1 3 1.1.1 2.2-.6 2.9-1.4z" /></svg>
  ),
  android: () => (
    <svg viewBox="0 0 24 24" fill="currentColor"><path d="M6.5 10h11v6a2.5 2.5 0 0 1-2.5 2.5H9A2.5 2.5 0 0 1 6.5 16z" /><path d="M7 9a5 5 0 0 1 10 0z" /><path d="m7.5 4 1.2 2M16.5 4l-1.2 2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" fill="none" /></svg>
  ),
  web: () => (
    <svg viewBox="0 0 24 24" {...stroke}><circle cx="12" cy="12" r="9" /><path d="M3 12h18" /><path d="M12 3c2.5 2.4 3.8 5.6 3.8 9s-1.3 6.6-3.8 9c-2.5-2.4-3.8-5.6-3.8-9S9.5 5.4 12 3z" /></svg>
  ),
  tv: () => (
    <svg viewBox="0 0 24 24" {...stroke}><rect x="2" y="6" width="20" height="13" rx="2" /><path d="m8 2 4 4 4-4" /></svg>
  ),
  gamepad: () => (
    <svg viewBox="0 0 24 24" {...stroke}><rect x="2" y="7" width="20" height="11" rx="5.5" /><path d="M7 10.5v4M5 12.5h4" /><circle cx="16" cy="11.5" r="1" fill="currentColor" stroke="none" /><circle cx="18.3" cy="13.8" r="1" fill="currentColor" stroke="none" /></svg>
  ),
  monitor: () => (
    <svg viewBox="0 0 24 24" {...stroke}><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></svg>
  ),
}

export function platformKey(s: any): string {
  const p = `${s.platform || ''} ${s.player || ''}`.toLowerCase()
  if (p.includes('windows')) return 'windows'
  if (/(macos|mac os|osx|ios|iphone|ipad|tvos|apple)/.test(p)) return 'apple'
  if (/(xbox|playstation|nintendo)/.test(p)) return 'gamepad'
  if (/(roku|tizen|webos|samsung|lg tv|android tv|shield|chromecast|kodi|smart tv)/.test(p)) return 'tv'
  if (p.includes('android')) return 'android'
  if (/(chrome|firefox|safari|edge|opera|web)/.test(p)) return 'web'
  return 'monitor'
}

// The Seerr mark (Overseerr's icon), for the "open in Seerr" link on posters.
export function SeerrIcon() {
  return (
    <svg viewBox="0 0 96 96" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="nx-seerr-a" x1="48" x2="117.5" y1="0" y2="69.5" gradientUnits="userSpaceOnUse"><stop stopColor="#C395FC" /><stop offset="1" stopColor="#4F65F5" /></linearGradient>
        <linearGradient id="nx-seerr-b" x1="28" x2="28" y1="8" y2="48" gradientUnits="userSpaceOnUse"><stop stopColor="#fff" stopOpacity=".4" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
      </defs>
      <path fill="url(#nx-seerr-a)" fillRule="evenodd" clipRule="evenodd" d="M48 96C74.5097 96 96 74.5097 96 48C96 21.4903 74.5097 0 48 0C21.4903 0 0 21.4903 0 48C0 74.5097 21.4903 96 48 96ZM80.0001 52C80.0001 67.464 67.4641 80 52.0001 80C36.5361 80 24.0001 67.464 24.0001 52C24.0001 49.1303 24.4318 46.3615 25.2338 43.7548C27.4288 48.6165 32.3194 52 38.0001 52C45.7321 52 52.0001 45.732 52.0001 38C52.0001 32.3192 48.6166 27.4287 43.755 25.2337C46.3616 24.4317 49.1304 24 52.0001 24C67.4641 24 80.0001 36.536 80.0001 52Z" />
      <path fill="#131928" fillRule="evenodd" clipRule="evenodd" opacity=".2" d="M80.0002 52C80.0002 67.464 67.4642 80 52.0002 80C36.864 80 24.5329 67.9897 24.017 52.9791C24.0057 53.318 24 53.6583 24 54C24 70.5685 37.4315 84 54 84C70.5685 84 84 70.5685 84 54C84 37.4315 70.5685 24 54 24C53.6597 24 53.3207 24.0057 52.9831 24.0169C67.9919 24.5347 80.0002 36.865 80.0002 52Z" />
      <path fill="url(#nx-seerr-b)" fillRule="evenodd" clipRule="evenodd" d="M48 12C28.1177 12 12 28.1177 12 48C12 50.2091 10.2091 52 8 52C5.79086 52 4 50.2091 4 48C4 23.6995 23.6995 4 48 4C50.2091 4 52 5.79086 52 8C52 10.2091 50.2091 12 48 12Z" />
    </svg>
  )
}

export function AudioIcon() {
  return <svg viewBox="0 0 24 24" {...stroke}><path d="M11 5 6 9H2v6h4l5 4z" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M18.5 5.5a9.5 9.5 0 0 1 0 13" /></svg>
}

export function CcIcon() {
  return <svg viewBox="0 0 24 24" {...stroke}><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M11 10.2a2.6 2.6 0 1 0 0 3.6M17.5 10.2a2.6 2.6 0 1 0 0 3.6" /></svg>
}

export function VideoIcon() {
  return <svg viewBox="0 0 24 24" {...stroke}><rect x="2" y="5" width="20" height="14" rx="2" /><path d="m10 9 5 3-5 3z" fill="currentColor" stroke="none" /></svg>
}
