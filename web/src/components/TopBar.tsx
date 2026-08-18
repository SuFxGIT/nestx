import { useEffect, useRef, useState } from 'react'
import { flushLayoutSave } from '@/lib/layout'
import {
  useStore, setState, getState, currentWidgets, currentTopbar, searchTarget,
  weatherEmoji, WMO_LABELS, notify, saveDraftSections,
} from '@/lib/store'

function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 5000)
    return () => clearInterval(t)
  }, [])
  return (
    <span className="tw-chip" data-widget="clock">
      <span className="tw-time">{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
      <span className="tw-date">{now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}</span>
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
      className={'tw-greeting' + (editable ? ' editing' : '')}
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

  return (
    <header className="topbar" style={style}>
      <div className="topbar-left">
        <a className="wordmark" href="#/" aria-label="NestX dashboard">Nest<span className="wordmark-x">X</span></a>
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
      <div className="topbar-right">
        <div className="topwidgets-info" id="tw-info">
          {widgets.weather.enabled ? <WeatherChip /> : null}
          {widgets.datetime.enabled ? <Clock /> : null}
        </div>
        <nav className="topnav" aria-label="Main">
          <a href="#/" className={route === 'dashboard' ? 'active' : ''} data-nav="dashboard">Dashboard</a>
          <button id="edit-btn" type="button" className={editMode ? 'active' : ''} aria-pressed={editMode} onClick={toggleEdit}>
            {editMode ? 'Done editing' : 'Edit dashboard'}
          </button>
          <a href="#/settings" className={route === 'settings' ? 'active' : ''} data-nav="settings">Settings</a>
        </nav>
      </div>
    </header>
  )
}
