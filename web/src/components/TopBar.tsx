import { useEffect, useRef, useState } from 'react'
import { Check, LayoutGrid, Pencil, Plus, Settings } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { flushLayoutSave } from '@/lib/layout'
import {
  useStore, useNarrow, shallowEqual, setState, getState, currentWidgets, currentTopbar,
  weatherEmoji, WMO_LABELS, notify, saveDraftSections, activeDashboard, isNarrow, TASK_DEFS,
} from '@/lib/store'
import { CARDS, MANAGED_CARDS, baseCardId, placeCard } from '@/dashboard/cards'
import { SearchForm } from '@/components/anatomy'
import { Wordmark } from '@/lib/icons'

// The + button beside Edit dashboard: pick a card, it lands on the current tab.
// A card already on the tab can be added again: the copy gets its own id and
// starts with the settings and size of the one already there.
function AddCardDialog({ onClose }: { onClose: () => void }) {
  useStore((s) => s.config.dashboards)
  const data = useStore((s) => s.data)
  const dash = activeDashboard()
  // one placement per click: a double click must not add the card twice
  const [busy, setBusy] = useState<string | null>(null)
  return (
    <Dialog open onOpenChange={(open: boolean) => { if (!open) onClose() }}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Add a card to {dash.name}</DialogTitle></DialogHeader>
        <div className="flex max-h-[60vh] flex-col gap-1 overflow-y-auto">
          {/* web pages and search bars are managed in Settings, Dashboard, like bookmarks */}
          {Object.entries(CARDS).filter(([id]) => !MANAGED_CARDS.has(id)).map(([id, card]) => {
            const placed = dash.layout.some((n: any) => baseCardId(n.id) === id)
            const feed = data?.[card.refreshTask || id]
            const notConnected = feed && !feed.ok && feed.error === 'notConfigured'
            const source = TASK_DEFS.find((td) => td.id === (card.refreshTask || id))?.sourceName
            return (
              <button
                key={id}
                type="button"
                disabled={notConnected || busy !== null}
                aria-busy={busy === id}
                className="hover:bg-accent flex items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors disabled:opacity-45"
                onClick={async () => {
                  if (busy) return
                  setBusy(id)
                  try {
                    if (await placeCard(id, activeDashboard().id)) notify(`${card.title} added to ${dash.name}`, 'ok')
                  } finally { setBusy(null) }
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
                <span className="text-muted-foreground font-mono text-[11px]">{notConnected ? 'Connect first' : placed ? 'Add another' : <Plus className="size-4" />}</span>
              </button>
            )
          })}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function Clock() {
  const cfg = useStore(() => currentWidgets().datetime, shallowEqual)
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
  const g = useStore(() => currentWidgets().greeting, shallowEqual)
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
    if (await saveDraftSections({ widgets })) notify('Greeting saved', 'ok')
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
  useStore((s) => s.config.widgets) // the widgets below follow a saved change
  const tb = useStore(() => currentTopbar(), shallowEqual)
  const narrow = useNarrow()
  const w = currentWidgets()

  const style: any = {}
  if (tb.style === 'color') style.background = tb.color
  else if (tb.style === 'transparent') style.background = 'transparent'
  if (!tb.blur) { style.backdropFilter = 'none'; (style as any).WebkitBackdropFilter = 'none' }

  const toggleEdit = (e?: { currentTarget: EventTarget | null }) => {
    // a clicked button keeps focus, which would hold the nav open after Done
    ;(e?.currentTarget as HTMLElement | null)?.blur?.()
    const s = getState()
    if (!s.editMode && isNarrow()) {
      notify('Layout edits need a wider window')
      return
    }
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
        <a className="wordmark" href="#/" aria-label="Nest X dashboard"><Wordmark /></a>
        <Greeting />
      </div>
      <div className="topwidgets-center" id="tw-center">
        {w.search.enabled && <SearchForm url={w.search.url} placeholder={w.search.placeholder} />}
      </div>
      <div className="topbar-right" ref={rightRef}
        onPointerDown={(e) => { if (e.pointerType === 'touch' && !peek) { e.preventDefault(); setPeek(true) } }}>
        <div className="topwidgets-info" id="tw-info">
          {w.weather.enabled ? <WeatherChip /> : null}
          {w.datetime.enabled ? <Clock /> : null}
        </div>
        <nav className="topnav" aria-label="Main">
          {route === 'dashboard' && (
            <>
              <button id="add-card-btn" type="button" title="Add a card to this tab" aria-label="Add a card to this tab"
                onClick={() => setAddOpen(true)}>
                <Plus className="size-4" />
              </button>
              <button id="edit-btn" type="button" className={editMode ? 'active' : ''} aria-pressed={editMode}
                disabled={narrow && !editMode}
                title={narrow && !editMode ? 'Layout edits need a wider window' : editMode ? 'Done editing' : 'Edit dashboard'}
                aria-label={narrow && !editMode ? 'Edit dashboard, layout edits need a wider window' : editMode ? 'Done editing' : 'Edit dashboard'}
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
