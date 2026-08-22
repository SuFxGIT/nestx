import { useEffect, useRef, useState } from 'react'
import { Check, LayoutGrid, Pencil, Plus, Settings } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { flushLayoutSave } from '@/lib/layout'
import {
  useStore, setState, getState, currentWidgets, currentTopbar, searchTarget,
  weatherEmoji, WMO_LABELS, notify, saveDraftSections,
  activeDashboard, currentDashboards, saveDashboards, placeInLayout,
  TASK_DEFS, DEFAULT_CARD_SIZE,
} from '@/lib/store'
import { CARDS } from '@/dashboard/cards'
import { NestSvg } from '@/lib/icons'

// The + button beside Edit dashboard: pick a card, it lands on the current tab.
function AddCardDialog({ onClose }: { onClose: () => void }) {
  useStore((s) => s.config.dashboards)
  const data = useStore((s) => s.data)
  const dash = activeDashboard()
  return (
    <Dialog open onOpenChange={(open: boolean) => { if (!open) onClose() }}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Add a card to {dash.name}</DialogTitle></DialogHeader>
        <div className="flex max-h-[60vh] flex-col gap-1 overflow-y-auto">
          {/* web page cards are managed in Settings, Dashboard, like bookmarks */}
          {Object.entries(CARDS).filter(([id]) => id !== 'iframe').map(([id, card]) => {
            const placed = dash.layout.some((n: any) => n.id === id)
            const feed = data?.[card.refreshTask || id]
            const notConnected = feed && !feed.ok && feed.error === 'notConfigured'
            const source = TASK_DEFS.find((td) => td.id === (card.refreshTask || id))?.sourceName
            return (
              <button
                key={id}
                type="button"
                disabled={placed || notConnected}
                className="hover:bg-accent flex items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors disabled:opacity-45"
                onClick={async () => {
                  const target = activeDashboard()
                  if (target.layout.some((n: any) => n.id === id)) return
                  await saveDashboards(currentDashboards().map((d) => d.id === target.id
                    ? { ...d, layout: placeInLayout(d.layout, id, DEFAULT_CARD_SIZE) }
                    : d))
                }}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[13px] font-medium">
                    {card.title}
                    {source ? <span className="text-muted-foreground font-mono text-[10px]">{source}</span> : null}
                    {notConnected ? <span className="font-mono text-[10px]" style={{ color: 'var(--nx-accent)' }}>not connected</span> : null}
                  </div>
                  <div className="text-muted-foreground truncate text-xs">{card.desc}</div>
                </div>
                <span className="text-muted-foreground font-mono text-[11px]">{placed ? 'On this tab' : notConnected ? 'Connect first' : <Plus className="size-4" />}</span>
              </button>
            )
          })}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function Clock() {
  const cfg = useStore((s) => currentWidgets().datetime)
  const seconds = cfg.seconds === true
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), seconds ? 1000 : 5000)
    return () => clearInterval(t)
  }, [seconds])

  const timeOpts: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' }
  if (seconds) timeOpts.second = '2-digit'
  if (cfg.timeFormat === '12') timeOpts.hour12 = true
  else if (cfg.timeFormat === '24') timeOpts.hour12 = false

  let dateStr = ''
  if (cfg.dateFormat === 'long') dateStr = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })
  else if (cfg.dateFormat === 'numeric') dateStr = now.toLocaleDateString()
  else if (cfg.dateFormat === 'iso') dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  else if (cfg.dateFormat !== 'none') dateStr = now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })

  return (
    <span className="tw-chip" data-widget="clock">
      <span className="tw-time">{now.toLocaleTimeString([], timeOpts)}</span>
      {dateStr ? <span className="tw-date">{dateStr}</span> : null}
    </span>
  )
}

function WeatherChip() {
  const entry = useStore((s) => (s.data ? s.data.weather : null))
  if (!entry || (!entry.ok && entry.error === 'pending')) return <span className="tw-chip" title="Fetching the weather">…</span>
  if (!entry.ok) {
    return <span className="tw-chip" title={entry.error === 'notConfigured' ? 'Set a location in Settings → Widgets' : entry.error}>⚠︎</span>
  }
  const { temp, unit, code, isDay, place } = entry.data
  return (
    <span className="tw-chip" title={`${WMO_LABELS[code] || 'Weather'} · ${place}`}>
      {weatherEmoji(code, isDay)} {temp}{unit}
    </span>
  )
}

function Greeting() {
  const editMode = useStore((s) => s.editMode)
  const route = useStore((s) => s.route)
  const g = useStore((s) => currentWidgets().greeting)
  const ref = useRef<HTMLSpanElement>(null)
  const editable = editMode && route === 'dashboard' && g.enabled

  useEffect(() => {
    if (ref.current && document.activeElement !== ref.current) ref.current.textContent = g.text
  }, [g.text, editable])

  if (!g.enabled || (!g.text && !editable)) return null

  const save = async () => {
    const text = (ref.current?.textContent || '').trim().slice(0, 80)
    if (text === g.text) return
    const widgets = { ...currentWidgets(), greeting: { ...g, text } }
    if (await saveDraftSections({ widgets })) notify('Greeting saved')
  }

  return (
    <span
      ref={ref}
      className={`tw-greeting tw-g-${g.font || 'sans'} tw-g-${g.size || 'md'} tw-g-${g.effect || 'none'}` + (editable ? ' editing' : '')}
      contentEditable={editable ? 'plaintext-only' as any : false}
      suppressContentEditableWarning
      data-placeholder="Type a greeting…"
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLElement).blur() } }}
      onBlur={() => { if (editable) save() }}
    />
  )
}

export function TopBar() {
  const route = useStore((s) => s.route)
  const editMode = useStore((s) => s.editMode)
  const widgets = useStore((s) => { s.config.widgets; return currentWidgets() })
  const tb = useStore((s) => { s.config.appearance; return currentTopbar() })
  const searchRef = useRef<HTMLInputElement>(null)

  const style: any = {}
  if (tb.style === 'color') style.background = tb.color
  else if (tb.style === 'transparent') style.background = 'transparent'
  if (!tb.blur) { style.backdropFilter = 'none'; (style as any).WebkitBackdropFilter = 'none' }

  const toggleEdit = () => {
    const s = getState()
    if (s.route === 'settings') {
      setState({ editMode: true })
      location.hash = '#/'
      return
    }
    const next = !s.editMode
    if (!next) flushLayoutSave()
    setState({ editMode: next })
    if (next) notify('Drag cards by their header; resize from the corner')
  }

  const [addOpen, setAddOpen] = useState(false)

  // Touch screens have no hover, so a tap on the right-hand slot peeks the
  // buttons in place of the widgets; a tap anywhere else, or a few idle
  // seconds, puts the widgets back.
  const [peek, setPeek] = useState(false)
  const rightRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!peek) return
    const away = (e: PointerEvent) => { if (!rightRef.current?.contains(e.target as Node)) setPeek(false) }
    document.addEventListener('pointerdown', away, true)
    const t = setTimeout(() => setPeek(false), 6000)
    return () => { document.removeEventListener('pointerdown', away, true); clearTimeout(t) }
  }, [peek])
  useEffect(() => { setPeek(false) }, [route])

  // while the dashboard is being edited the buttons stay put, so Done is
  // always in reach; the checkmark hands them back to hover
  const editing = editMode && route === 'dashboard'

  return (
    <header className={'topbar' + (peek ? ' peek' : '') + (editing ? ' editing' : '')} style={style}>
      <div className="topbar-left">
        <a className="wordmark" href="#/" aria-label="NestX dashboard"><span className="wordmark-nest"><NestSvg /></span>Nest<span className="wordmark-x">X</span></a>
        <Greeting />
      </div>
      <div className="topwidgets-center" id="tw-center">
        {widgets.search.enabled && (
          <form
            className="topsearch"
            onSubmit={(e) => {
              e.preventDefault()
              const q = searchRef.current?.value.trim()
              if (!q) return
              window.open(searchTarget(widgets.search.url, q), '_blank', 'noopener')
              if (searchRef.current) searchRef.current.value = ''
            }}
          >
            <input ref={searchRef} type="search" className="topsearch-input" placeholder={widgets.search.placeholder} aria-label="Search" spellCheck={false} />
          </form>
        )}
      </div>
      <div className="topbar-right" ref={rightRef}
        onPointerDown={(e) => { if (e.pointerType === 'touch' && !peek) { e.preventDefault(); setPeek(true) } }}>
        <div className="topwidgets-info" id="tw-info">
          {widgets.weather.enabled ? <WeatherChip /> : null}
          {widgets.datetime.enabled ? <Clock /> : null}
        </div>
        <nav className="topnav" aria-label="Main">
          {route === 'dashboard' && (
            <>
              <button id="add-card-btn" type="button" title="Add a card to this tab" aria-label="Add a card to this tab"
                onClick={() => setAddOpen(true)}>
                <Plus className="size-4" />
              </button>
              <button id="edit-btn" type="button" className={editMode ? 'active' : ''} aria-pressed={editMode}
                title={editMode ? 'Done editing' : 'Edit dashboard'} aria-label={editMode ? 'Done editing' : 'Edit dashboard'}
                onClick={toggleEdit}>
                {editMode ? <Check className="size-4" /> : <Pencil className="size-4" />}
              </button>
            </>
          )}
          <a href="#/" className={route === 'dashboard' ? 'active' : ''} data-nav="dashboard"
            title="Dashboard" aria-label="Dashboard">
            <LayoutGrid className="size-4" />
          </a>
          <a href="#/settings" className={route === 'settings' ? 'active' : ''} data-nav="settings"
            title="Settings" aria-label="Settings">
            <Settings className="size-4" />
          </a>
        </nav>
      </div>
      {addOpen ? <AddCardDialog onClose={() => setAddOpen(false)} /> : null}
    </header>
  )
}
