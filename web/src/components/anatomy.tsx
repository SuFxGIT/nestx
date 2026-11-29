// The four card view modes from the NestX Card Anatomy spec, as React
// components: ListRow (two-line), CompactRow (one-line), PosterStrip (drag
// strip), plus Chip / ProgressBar / card body states shared by every card.
import { Children, cloneElement, useEffect, useRef, useState, type ReactNode } from 'react'
import { Empty, EmptyDescription, EmptyMedia } from '@/components/ui/empty'
import { Spinner } from '@/components/ui/spinner'
import { NestSvg, SeerrIcon } from '@/lib/icons'
import { progressFill, currentProgressLook, useStore, shallowEqual, currentGeneral, searchTarget } from '@/lib/store'

export function Chip({ tone = '', icon, title, children, className }: { tone?: string; icon?: ReactNode; title?: string; children?: ReactNode; className?: string }) {
  return (
    <span className={'chip' + (tone ? ` ${tone}` : '') + (icon ? ' icon' : '') + (className ? ` ${className}` : '')} title={title}>
      {icon ? <span className="chip-ic">{icon}</span> : null}
      {children}
    </span>
  )
}

// invert flips the color scale for usage bars, where a full bar is the bad end.
// Shape, thickness and opacity come from the root variables applyProgressLook()
// sets (Settings, Appearance, Progress bars); the color preset is read here since
// it depends on this bar's own progress.
export function ProgressBar({ progress, slim = false, glow = false, pct = false, invert = false, extraClass = '', title, label }: {
  progress: number; slim?: boolean; glow?: boolean; pct?: boolean; invert?: boolean; extraClass?: string; title?: string
  // what the bar measures, read out with its value: "Memory, 42%"
  label?: string
}) {
  const look = useStore(() => currentProgressLook(), shallowEqual)
  const p = Math.min(100, Math.max(0, Number(progress) || 0))
  const fill = progressFill(p, invert, look)
  return (
    <div
      className={'progressbar' + (slim ? ' slim' : '') + (extraClass ? ` ${extraClass}` : '')}
      role="progressbar" aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100} title={title}
      aria-label={label ? `${label}, ${Math.round(p)}%` : title || `${Math.round(p)}%`}
    >
      <div className="fill" style={{ width: `${p}%`, background: fill.color, boxShadow: glow || look.glow ? fill.glow : undefined }} />
      {pct ? <span className="pct">{Math.round(p)}%</span> : null}
    </div>
  )
}

// List mode: two lines with an optional lead element spanning both.
export function ListRow({ thumbUrl, fallbackChar, lead, className, title, titleRight, subLeft, subCenter, subRight }: {
  thumbUrl?: string | null; fallbackChar?: string; lead?: ReactNode; className?: string
  title: string; titleRight?: ReactNode; subLeft?: ReactNode; subCenter?: ReactNode; subRight?: ReactNode
}) {
  const art = lead
    || (thumbUrl ? <img className="wh-thumb" src={thumbUrl} alt="" loading="lazy" draggable={false} />
      : fallbackChar ? <div className="wh-noart">{fallbackChar}</div> : null)
  return (
    <div className={'wh-row' + (className ? ` ${className}` : '')}>
      {art}
      <div className="wh-main">
        <div className="wh-top">
          <span className="wh-title" title={title}>{title}</span>
          {titleRight}
        </div>
        <div className="wh-sub">
          <span className="wh-user">{subLeft}</span>
          {subCenter || <span className="wh-flex" />}
          {subRight}
        </div>
      </div>
    </div>
  )
}

// The corner link on a poster that opens the title in Seerr; shows on hover.
// Pointer events stop here so the drag strip does not start a drag on it.
export function SeerrLink({ href }: { href: string | null }) {
  if (!href) return null
  return (
    <a className="ra-seerr" href={href} target="_blank" rel="noopener" title="Open in Seerr" aria-label="Open in Seerr"
      draggable={false} onPointerDown={(e) => e.stopPropagation()}>
      <SeerrIcon />
    </a>
  )
}

// The search box: type, Enter, and the engine opens in a new tab. Shared by
// the top bar widget and the Search card.
export function SearchForm({ url, placeholder }: { url: string; placeholder: string }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <form
      className="topsearch"
      onSubmit={(e) => {
        e.preventDefault()
        const q = ref.current?.value.trim()
        if (!q) return
        window.open(searchTarget(url, q), '_blank', 'noopener')
        if (ref.current) ref.current.value = ''
      }}
    >
      <input ref={ref} type="search" className="topsearch-input" placeholder={placeholder} aria-label="Search" spellCheck={false} />
    </form>
  )
}

// Compact mode: everything on one line.
export function CompactRow({ lead, className, primary, primaryTitle, center, badges }: {
  lead?: ReactNode; className?: string; primary: ReactNode; primaryTitle?: string; center?: ReactNode; badges?: ReactNode
}) {
  return (
    <div className={'c-row wh-chips' + (className ? ` ${className}` : '')}>
      {lead}
      <span className="c-title" title={primaryTitle || ''}>{primary}</span>
      {center}
      {badges}
    </div>
  )
}

// Posters mode: a momentum drag-strip; grab, throw, it glides.
export function PosterStrip({ children, scrollKey }: { children: ReactNode; scrollKey: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const scrollMemo = useRef<Record<string, number>>({})
  // "Scroll inside cards" off also stops the strip: CSS hides the horizontal
  // overflow, and skipping the listeners keeps drag/glide from moving it anyway.
  const canScroll = useStore(() => currentGeneral().cardScroll !== false)

  useEffect(() => {
    const strip = ref.current
    if (!strip) return
    if (!canScroll) { strip.scrollLeft = 0; return }
    strip.scrollLeft = scrollMemo.current[scrollKey] || 0

    let down = false
    let dragging = false
    let startX = 0
    let startScroll = 0
    let velocity = 0
    let raf = 0
    const samples: { x: number; t: number }[] = []
    const stopGlide = () => { if (raf) cancelAnimationFrame(raf); raf = 0 }

    // Rubber band at the ends. The strip scrolls natively, so it cannot move
    // past its edges; the overshoot is drawn as a transform on top instead.
    // Capped low and resisted hard on purpose: a nudge, not a trampoline.
    const MAX_STRETCH = 128
    const RESIST = 0.8
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
    const maxScroll = () => strip.scrollWidth - strip.clientWidth
    const canBounce = () => !reduceMotion && maxScroll() > 1
    let stretch = 0
    let kickTimer: any = null
    let springDone: (() => void) | null = null
    const setStretch = (px: number) => {
      stretch = px
      strip.style.transform = px ? `translateX(${px}px)` : ''
    }
    // spring back: one eased transition, then the inline style is cleared
    const springBack = () => {
      if (!stretch) return
      strip.style.transition = 'transform 0.5s cubic-bezier(0.2, 0.8, 0.3, 1)'
      setStretch(0)
      if (springDone) strip.removeEventListener('transitionend', springDone)
      const done = () => { strip.style.transition = ''; strip.removeEventListener('transitionend', done); springDone = null }
      springDone = done
      strip.addEventListener('transitionend', done)
    }

    const onDown = (e: PointerEvent) => {
      down = true; dragging = false
      startX = e.clientX; startScroll = strip.scrollLeft
      samples.length = 0
      samples.push({ x: e.clientX, t: performance.now() })
      stopGlide()
      strip.style.transition = ''
    }
    const onMove = (e: PointerEvent) => {
      if (!down) return
      const dx = e.clientX - startX
      if (!dragging) {
        if (Math.abs(dx) < 4) return
        dragging = true
        strip.classList.add('dragging')
        strip.setPointerCapture(e.pointerId)
      }
      const wanted = startScroll - dx
      const limit = maxScroll()
      strip.scrollLeft = wanted
      if (canBounce()) {
        const over = wanted < 0 ? wanted : wanted > limit ? wanted - limit : 0
        const give = Math.sign(over) * Math.min(MAX_STRETCH, Math.abs(over) * RESIST)
        // pulling past the start drags content right, so the sign flips
        setStretch(-give)
      }
      const now = performance.now()
      samples.push({ x: e.clientX, t: now })
      while (samples.length > 2 && now - samples[0].t > 80) samples.shift()
    }
    const release = () => {
      if (!down) return
      down = false
      if (!dragging) return
      strip.classList.remove('dragging')
      if (stretch) { springBack(); return }
      const first = samples[0]
      const last = samples[samples.length - 1]
      const dt = last.t - first.t
      if (samples.length < 2 || dt <= 0) return
      velocity = ((last.x - first.x) / dt) * 1000
      let prev = performance.now()
      const glide = (now: number) => {
        const elapsed = Math.min(0.05, (now - prev) / 1000)
        prev = now
        strip.scrollLeft -= velocity * elapsed
        scrollMemo.current[scrollKey] = strip.scrollLeft
        // hitting an end mid-glide: a small kick in the direction of travel,
        // scaled by how fast it arrived, then the spring takes it home
        const limit = maxScroll()
        const atEnd = (velocity > 0 && strip.scrollLeft <= 0) || (velocity < 0 && strip.scrollLeft >= limit)
        if (atEnd && canBounce() && Math.abs(velocity) > 120) {
          const kick = Math.sign(velocity) * Math.min(MAX_STRETCH, Math.abs(velocity) * 0.064)
          strip.style.transition = 'transform 0.12s ease-out'
          setStretch(kick)
          clearTimeout(kickTimer)
          kickTimer = setTimeout(() => { kickTimer = null; springBack() }, 120)
          raf = 0
          return
        }
        velocity *= Math.exp(-elapsed / 0.45)
        if (Math.abs(velocity) > 15) raf = requestAnimationFrame(glide)
        else raf = 0
      }
      raf = requestAnimationFrame(glide)
    }
    const onScroll = () => { scrollMemo.current[scrollKey] = strip.scrollLeft }

    strip.addEventListener('pointerdown', onDown)
    strip.addEventListener('pointermove', onMove)
    strip.addEventListener('pointerup', release)
    strip.addEventListener('pointercancel', release)
    strip.addEventListener('wheel', stopGlide, { passive: true })
    strip.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      stopGlide()
      clearTimeout(kickTimer)
      if (springDone) strip.removeEventListener('transitionend', springDone)
      strip.style.transform = ''
      strip.style.transition = ''
      strip.removeEventListener('pointerdown', onDown)
      strip.removeEventListener('pointermove', onMove)
      strip.removeEventListener('pointerup', release)
      strip.removeEventListener('pointercancel', release)
      strip.removeEventListener('wheel', stopGlide)
      strip.removeEventListener('scroll', onScroll)
    }
  }, [scrollKey, canScroll])

  return <div className="ra-strip" ref={ref}>{children}</div>
}

// Rows vanish from the DOM the instant their data does, so an exit animation
// needs the departed element kept around for the length of it. This renders a
// plain fragment (no wrapper element, so flex and grid parents are untouched)
// holding the live children plus the ones that just left, tagged .row-exit and
// slotted back beside the rows they used to sit next to. Entrances need no JS
// at all: the CSS @starting-style rules fire on insertion.
const EXIT_MS = 260

export function AnimatedList({ children }: { children: ReactNode }) {
  const incoming = Children.toArray(children) as any[]
  const keySig = incoming.map((c) => String(c.key)).join('|')
  const prev = useRef<any[]>([])
  const timer = useRef<any>(null)
  const [exiting, setExiting] = useState<{ els: any[]; gone: Set<string> } | null>(null)

  // membership changed: snapshot whatever left, for one animation's worth of time
  useEffect(() => {
    const live = new Set(incoming.map((c) => String(c.key)))
    const gone = prev.current.map((c) => String(c.key)).filter((k) => !live.has(k))
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    if (!gone.length) {
      setExiting((cur) => (cur ? null : cur))
      return
    }
    setExiting({ els: prev.current, gone: new Set(gone) })
    timer.current = setTimeout(() => { timer.current = null; setExiting(null) }, EXIT_MS)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keySig])

  // declared after the effect above, so that one still sees the previous children
  useEffect(() => { prev.current = incoming })

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  if (!exiting) return <>{incoming}</>

  // Walk the old and new lists together so a departing row stays put relative to
  // the rows that outlived it, instead of jumping to its old numeric index when
  // something was prepended in the same poll.
  const live = new Set(incoming.map((c) => String(c.key)))
  const oldKeys = exiting.els.map((c) => String(c.key))
  const wasThere = new Set(oldKeys)
  const out: any[] = []
  let oi = 0
  const pushGhost = (i: number) => {
    const key = oldKeys[i]
    // an item that returned before its ghost expired keeps its live row only
    if (!exiting.gone.has(key) || live.has(key)) return
    const el = exiting.els[i]
    out.push(cloneElement(el, { className: `${el.props?.className || ''} row-exit`.trim() }))
  }

  for (const el of incoming) {
    const key = String(el.key)
    if (wasThere.has(key)) {
      while (oi < exiting.els.length && oldKeys[oi] !== key) { pushGhost(oi); oi++ }
      oi++
    }
    out.push(el)
  }
  while (oi < exiting.els.length) { pushGhost(oi); oi++ }

  return <>{out}</>
}

export function EmptyNest({ text }: { text: string }) {
  return (
    <Empty className="widget-empty border-0 bg-transparent p-0">
      <EmptyMedia variant="default" className="mini-nest bg-transparent"><NestSvg /></EmptyMedia>
      <EmptyDescription>{text}</EmptyDescription>
    </Empty>
  )
}

// The shared unreachable / not-configured / fetching / error body states.
// Returns null when the entry is OK and the card should render its content.
// Disconnected cards can't be added anymore (the + dialog and Settings, Cards
// disable them), so the not-configured state only appears when an integration
// is removed after placement; a quiet nest is enough.
// Before the first /api/data answer this is just "still loading"; the red
// unreachable state is reserved for a poll that actually failed. A component
// of its own, so it follows the failure flag without the card body reading it.
function NoEntryState() {
  const failed = useStore((s) => s.dataFailed)
  if (!failed) return <div className="widget-empty"><Spinner className="size-4" /> Fetching…</div>
  return <div className="widget-empty err">Can't reach the NestX server, this card fills in once it answers</div>
}

export function CardStates({ entry }: { entry: any; connectText?: string }) {
  if (!entry) return <NoEntryState />
  if (!entry.ok && entry.error === 'notConfigured') {
    return <EmptyNest text="Not connected" />
  }
  if (!entry.ok && entry.error === 'pending') {
    return <div className="widget-empty"><Spinner className="size-4" /> Fetching…</div>
  }
  if (!entry.ok) return <div className="widget-empty err">{entry.error}</div>
  return null
}

export function cardReady(entry: any): boolean {
  return !!(entry && entry.ok)
}
