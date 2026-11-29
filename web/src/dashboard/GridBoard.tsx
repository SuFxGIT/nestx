// Gridstack wrapper: the grid itself stays imperative (all the hard-won
// behavior, 1px rows, columnMax=14, fit-to-content, height snapping, per-tab
// saves, ports unchanged), while card content renders into the items through
// React portals.
import { Component, createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { GridStack } from 'gridstack'
import 'gridstack/dist/gridstack.min.css'
import { RefreshCw, Settings2, X } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cardDef, baseCardId, CardIdContext, CommonCardSettings } from './cards'
import { FieldGroup } from '@/components/ui/field'
import { Separator } from '@/components/ui/separator'
import { flushLayoutSave, queueLayoutSave } from '@/lib/layout'
import {
  GRID_CELL, GRID_MARGIN, GRID_MIN_ROWS, ONE_COLUMN_MAX,
  useStore, shallowEqual, cardSetting, currentColumns, currentGridPrefs, currentRowSnap, getBookmark, notify, runTaskNow,
} from '@/lib/store'

type BoardApi = {
  grid: () => any
  removeItem: (gsId: string) => void
  fitCard: (cardId: string) => void
  unfitCard: (cardId: string) => void
  openSettings: (cardId: string) => void
}

const BoardContext = createContext<BoardApi | null>(null)

function snapCard(grid: any, itemEl: any) {
  if (!grid || !itemEl) return
  const node = itemEl.gridstackNode
  if (!node) return
  const step = currentRowSnap()
  const patch: any = {}
  const h = Math.max(GRID_MIN_ROWS, Math.round(node.h / step) * step)
  if (h !== node.h) patch.h = h
  // in free-float mode the vertical position snaps like columns do; packed
  // grids place y themselves
  if (currentGridPrefs().compaction === 'none') {
    const y = Math.max(0, Math.round(node.y / step) * step)
    if (y !== node.y) patch.y = y
  }
  if (Object.keys(patch).length) grid.update(itemEl, patch)
}

function fitCardById(grid: any, host: HTMLElement | null, cardId: string) {
  if (!grid || !host || cardSetting(cardId, 'fitContent', false) !== true) return
  const itemEl = host.querySelector(`.grid-stack-item[gs-id="${cardId}"]`) as any
  if (!itemEl) return
  // never resize anything while an interaction is live, it displaces the placeholder
  if (host.querySelector('.ui-draggable-dragging, .ui-resizable-resizing')) return
  // a hidden header is not in the DOM at all outside edit mode
  const head = itemEl.querySelector('.widget-head') as HTMLElement | null
  const body = itemEl.querySelector('.widget-body') as HTMLElement
  if (!body) return
  const prevHeight = body.style.height
  const prevFlex = body.style.flex
  body.style.height = '0px'
  body.style.flex = '0 0 auto'
  const intrinsic = body.scrollHeight
  body.style.height = prevHeight
  body.style.flex = prevFlex
  const needed = (head ? head.offsetHeight : 0) + intrinsic + 2
  // fitted cards may shrink below the normal 95-row floor, all the way down to
  // just the header when the body is empty; minH follows so gridstack won't clamp
  const rows = Math.ceil((needed + GRID_MARGIN * 2) / GRID_CELL)
  const node = itemEl.gridstackNode
  if (node && (node.h !== rows || node.minH !== Math.min(GRID_MIN_ROWS, rows))) {
    grid.update(itemEl, { h: rows, minH: Math.min(GRID_MIN_ROWS, rows) })
  }
}

// turning fit off restores the normal floor so manual resizing behaves again
function unfitCardById(grid: any, host: HTMLElement | null, cardId: string) {
  const itemEl = host?.querySelector(`.grid-stack-item[gs-id="${cardId}"]`) as any
  const node = itemEl?.gridstackNode
  if (!grid || !node || (node.minH ?? 0) >= GRID_MIN_ROWS) return
  grid.update(itemEl, { minH: GRID_MIN_ROWS, h: Math.max(node.h || 0, GRID_MIN_ROWS) })
}

// One grid item: gridstack reads its geometry from the gs-* attributes, and the
// inner .widget div is what a card's React portal renders into.
function buildItemEl(item: any): { itemEl: HTMLElement; content: HTMLElement } {
  const itemEl = document.createElement('div')
  itemEl.className = 'grid-stack-item'
  itemEl.setAttribute('gs-id', item.id)
  itemEl.setAttribute('gs-x', String(item.x))
  itemEl.setAttribute('gs-y', String(item.y))
  itemEl.setAttribute('gs-w', String(item.w))
  itemEl.setAttribute('gs-h', String(item.h))
  itemEl.setAttribute('gs-min-w', item.id.startsWith('bm-') ? '1' : '2')
  itemEl.setAttribute('gs-min-h', '95')
  const content = document.createElement('div')
  content.className = 'grid-stack-item-content widget'
  itemEl.appendChild(content)
  return { itemEl, content }
}

export function GridBoard({ layout, editMode }: { layout: any[]; editMode: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const gridRef = useRef<any>(null)
  const [mounts, setMounts] = useState<{ gsId: string; el: HTMLElement }[]>([])
  const [settingsCard, setSettingsCard] = useState<string | null>(null)
  const prefs = currentGridPrefs()

  // The grid is only torn down and rebuilt when its own preferences change.
  // Membership changes (a card added or removed) are synced in place below, so
  // the cards that stay put are never remounted and never flicker.
  const columns = currentColumns()
  const membership = layout.map((n) => n.id).sort().join('|')
  const prefsKey = `${prefs.compaction}:${prefs.resize}:${columns}`

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    host.innerHTML = ''
    const items: { gsId: string; el: HTMLElement }[] = []
    // render in visual order so vertical compaction packs deterministically
    const sorted = [...layout].sort((a, b) => (a.y - b.y) || (a.x - b.x))
    for (const item of sorted) {
      const { itemEl, content } = buildItemEl(item)
      host.appendChild(itemEl)
      items.push({ gsId: item.id, el: content })
    }

    const grid = GridStack.init({
      cellHeight: GRID_CELL,
      margin: GRID_MARGIN,
      column: columns,
      animate: true,
      // gridstack 14 replaced `float` with `mode`: 'float' leaves cards where they
      // are dropped, 'top' packs them upward (vertical compaction)
      mode: prefs.compaction === 'none' ? 'float' : 'top',
      resizable: { handles: prefs.resize === 'all' ? 'se,sw,ne,nw' : 'se' },
      staticGrid: !editMode,
      handle: '.drag-handle',
      // columnMax MUST match the configured column count: responsive mode
      // derives the count from it (default 12), silently overriding `column`.
      columnOpts: { breakpointForWindow: true, columnMax: columns, breakpoints: [{ w: ONE_COLUMN_MAX, c: 1 }] },
    } as any, host)
    gridRef.current = grid

    // attach one frame late so load-time packing never overwrites the saved
    // layout; queueLayoutSave ignores everything outside edit mode, so a
    // fit-to-content height change on a locked grid never posts
    const changeFrame = requestAnimationFrame(() => {
      if (gridRef.current === grid) grid.on('change', () => queueLayoutSave(grid))
    })
    // While dragging near other cards, the engine can settle the node a column
    // or two left of where the helper visually sits under the cursor. Track the
    // helper's real pixel position and commit that column on drop.
    let lastDragLeft: number | null = null
    // gridstack's own 'drag' event only fires on column changes, so track the
    // helper's true pixel position on every pointer move instead
    let correcting = 0
    const trackHelper = () => {
      const helper = host.querySelector('.ui-draggable-dragging') as any
      if (!helper) return
      lastDragLeft = helper.getBoundingClientRect().left
      // live-correct the placeholder column so it tracks the cursor instead of
      // stalling when the collision engine rejects intermediate positions
      if (correcting) return
      correcting = requestAnimationFrame(() => {
        correcting = 0
        const node = helper.gridstackNode
        if (!node || lastDragLeft == null) return
        const cw = grid.cellWidth()
        const desired = Math.max(0, Math.min(columns - node.w, Math.round((lastDragLeft - host.getBoundingClientRect().left) / cw)))
        if (desired === node.x) return
        // update() runs the engine's begin/endUpdate cycle, which deletes the
        // drag bookkeeping (_orig); losing it crashes gridstack's mouseup
        const orig = node._orig
        try { grid.update(helper, { x: desired }) } catch { /* the engine refused this column, the drop corrects it */ }
        if (orig && !node._orig) node._orig = orig
      })
    }
    // the trackers only listen while a card is actually being dragged
    let tracking = false
    const startTracking = () => {
      if (tracking) return
      tracking = true
      document.addEventListener('pointermove', trackHelper)
      document.addEventListener('mousemove', trackHelper)
    }
    const stopTracking = () => {
      if (!tracking) return
      tracking = false
      document.removeEventListener('pointermove', trackHelper)
      document.removeEventListener('mousemove', trackHelper)
      if (correcting) { cancelAnimationFrame(correcting); correcting = 0 }
    }
    const correctDrop = (_e: any, elItem: any) => {
      const node = elItem && elItem.gridstackNode
      if (lastDragLeft == null || !node) { lastDragLeft = null; return }
      const hostRect = host.getBoundingClientRect()
      const cw = grid.cellWidth()
      const desired = Math.max(0, Math.min(columns - node.w, Math.round((lastDragLeft - hostRect.left) / cw)))
      lastDragLeft = null
      if (desired !== node.x) grid.update(elItem, { x: desired })
    }
    const settleTimers = new Set<any>()
    const settle = (_e: any, elItem: any) => {
      const node = elItem && elItem.gridstackNode
      const id = (node && node.id) || (elItem && elItem.getAttribute && elItem.getAttribute('gs-id'))
      const t = setTimeout(() => {
        settleTimers.delete(t)
        if (gridRef.current !== grid) return
        if (id && !String(id).startsWith('bm-') && cardSetting(id, 'fitContent', false) === true) fitCardById(grid, host, id)
        else snapCard(grid, elItem)
      }, 60)
      settleTimers.add(t)
    }
    // while a card moves, nothing on the page may be selected: a selection
    // sweeping under the pointer fights the drag and stutters it
    const lockSelection = () => {
      document.body.classList.add('nx-dragging')
      try { window.getSelection()?.removeAllRanges() } catch { /* nothing selected */ }
    }
    grid.on('dragstart', (() => { lockSelection(); startTracking() }) as any)
    grid.on('resizestart', lockSelection as any)
    grid.on('resizestop', ((e: any, elItem: any) => { document.body.classList.remove('nx-dragging'); settle(e, elItem) }) as any)
    // gridstack keeps ONE handler per event name, so dragstop must do all three
    grid.on('dragstop', ((e: any, elItem: any) => { document.body.classList.remove('nx-dragging'); stopTracking(); correctDrop(e, elItem); settle(e, elItem) }) as any)

    setMounts(items)
    return () => {
      cancelAnimationFrame(changeFrame)
      stopTracking()
      for (const t of settleTimers) clearTimeout(t)
      settleTimers.clear()
      document.body.classList.remove('nx-dragging')
      flushLayoutSave()
      grid.destroy(false)
      if (gridRef.current === grid) gridRef.current = null
      setMounts([])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefsKey])

  // Incremental sync: remove widgets whose ids left the layout, add widgets for
  // ids that arrived, leave everything else exactly where it is. A card removed
  // through the header button is already gone from the DOM by the time its
  // layout save lands here, so that path only drops its portal.
  useEffect(() => {
    const grid = gridRef.current
    const host = hostRef.current
    if (!grid || !host) return
    const wanted = new Map(layout.map((n) => [n.id, n]))
    const present = new Set<string>()
    for (const el of Array.from(host.querySelectorAll('.grid-stack-item'))) {
      const id = el.getAttribute('gs-id') || ''
      if (wanted.has(id)) present.add(id)
      else grid.removeWidget(el as any, true)
    }
    const added: { gsId: string; el: HTMLElement }[] = []
    for (const item of layout) {
      if (present.has(item.id)) continue
      const { itemEl, content } = buildItemEl(item)
      host.appendChild(itemEl)
      grid.makeWidget(itemEl)
      added.push({ gsId: item.id, el: content })
    }
    setMounts((ms) => {
      const kept = ms.filter((m) => wanted.has(m.gsId))
      if (kept.length === ms.length && !added.length) return ms
      return [...kept, ...added]
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [membership])

  useEffect(() => {
    if (gridRef.current) gridRef.current.setStatic(!editMode)
  }, [editMode])

  // stable for the board's life: the cards' fit effects list these as deps
  const [api] = useState<BoardApi>(() => ({
    grid: () => gridRef.current,
    removeItem: (gsId) => {
      const grid = gridRef.current
      const itemEl = hostRef.current?.querySelector(`.grid-stack-item[gs-id="${gsId}"]`)
      if (!grid || !itemEl) return
      grid.removeWidget(itemEl as any)
      queueLayoutSave(grid)
    },
    fitCard: (cardId) => fitCardById(gridRef.current, hostRef.current, cardId),
    unfitCard: (cardId) => unfitCardById(gridRef.current, hostRef.current, cardId),
    openSettings: (cardId) => setSettingsCard(cardId),
  }))

  const settingsDef = settingsCard ? cardDef(settingsCard) : null
  const settingsTitle = useStore((s) => (settingsCard && cardSetting(settingsCard, 'title', '')) || settingsDef?.title || '')

  return (
    <BoardContext.Provider value={api}>
      <div className="grid-stack" ref={hostRef} />
      {mounts.map((m) =>
        createPortal(
          m.gsId.startsWith('bm-')
            ? <BookmarkTileContent bookmarkId={m.gsId.slice(3)} gsId={m.gsId} editMode={editMode} />
            : <CardShell cardId={m.gsId} editMode={editMode} />,
          m.el,
          m.gsId,
        ),
      )}
      <Dialog open={!!settingsCard} onOpenChange={(open: boolean) => { if (!open) setSettingsCard(null) }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{settingsTitle}</DialogTitle></DialogHeader>
          {settingsDef ? (
            <CardIdContext.Provider value={settingsCard || ''}>
              <FieldGroup><CommonCardSettings /></FieldGroup>
              {settingsDef.Settings ? <><Separator className="my-4" /><settingsDef.Settings /></> : null}
            </CardIdContext.Provider>
          ) : null}
        </DialogContent>
      </Dialog>
    </BoardContext.Provider>
  )
}

// A card that throws while rendering shows a plain line in its own body and
// leaves the rest of the dashboard alone. New data gets it another try.
class CardBoundary extends Component<{ resetKey: unknown; fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: unknown) {
    console.error('[nestx] a card failed to render', error)
  }
  componentDidUpdate(prev: { resetKey: unknown }) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false })
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

const CARD_CRASH = <div className="widget-empty err card-crash">This card hit an error, reload the page or open its settings</div>

function CardShell({ cardId, editMode }: { cardId: string; editMode: boolean }) {
  const board = useContext(BoardContext)!
  // cardId is this copy's id; base is the card type, which names the task
  const base = baseCardId(cardId) || cardId
  const card = cardDef(cardId)!
  const taskId = card.refreshTask || base
  // what the body shows from the task: the data block keeps its identity
  // across polls while unchanged, so this only moves when the card's own data does
  const content = useStore((s) => {
    const e = s.data ? s.data[taskId] : null
    return e ? (e.ok ? e.data : e.error) : null
  })
  const mode = useStore(() => cardSetting(cardId, 'viewMode', ''))
  const fit = useStore(() => cardSetting(cardId, 'fitContent', false) === true)
  const title = useStore(() => cardSetting(cardId, 'title', '') || card.title)
  const hideHeader = useStore(() => cardSetting(cardId, 'hideHeader', false) === true)
  // any other setting can change the body's height too (a metric toggled off,
  // a different look-ahead); the entry is flat, so a shallow compare is exact
  const settings = useStore((s) => s.config.cards[cardId] || null, shallowEqual)
  const [refreshing, setRefreshing] = useState(false)

  const bodyClass = ['widget-body']
  if (base === 'showcase') bodyClass.push('sc-body')
  else if (base === 'iframe') bodyClass.push('if-body')
  else if (base === 'search') bodyClass.push('sh-body')
  else if (mode === 'compact') bodyClass.push('compact')
  else if (mode === 'posters') bodyClass.push('ra-mode')
  else if (mode === 'ticker') bodyClass.push('ticker')
  if (fit) bodyClass.push('fit')
  // a hidden header leaves the DOM entirely outside edit mode, so nothing of it
  // (title, count, action button, edit buttons) can paint; editing brings it
  // back as the drag handle and the way into the settings
  const headerShown = !hideHeader || editMode
  if (!headerShown) bodyClass.push('headless')

  // fit-to-content re-measures when this card's data, mode, settings, or the
  // toggle change, and on edit mode, which brings a hidden header back
  const { fitCard, unfitCard } = board
  useLayoutEffect(() => {
    if (fit) queueMicrotask(() => fitCard(cardId))
    else queueMicrotask(() => unfitCard(cardId))
  }, [content, mode, fit, settings, editMode, cardId, fitCard, unfitCard])

  const stop = { onPointerDown: (e: any) => e.stopPropagation(), onMouseDown: (e: any) => e.stopPropagation(), onTouchStart: (e: any) => e.stopPropagation() }

  const refresh = async () => {
    setRefreshing(true)
    try {
      const r = await runTaskNow(taskId)
      if (r && r.ok === false) {
        notify(r.error === 'notConfigured'
          ? `${title} is not connected, set it up in Settings → Integrations`
          : `${title} did not refresh: ${r.error || 'unknown error'}`, 'error')
      }
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <CardIdContext.Provider value={cardId}>
      {headerShown ? <div className={'widget-head drag-handle' + (hideHeader ? ' head-hidden' : '')}>
        <span className="widget-title">{title}</span>
        <span className="widget-count">{card.Count ? <CardBoundary resetKey={content} fallback={null}><card.Count /></CardBoundary> : null}</span>
        <span className="widget-spacer" />
        {card.HeaderAction && !editMode ? <CardBoundary resetKey={content} fallback={null}><card.HeaderAction /></CardBoundary> : null}
        {card.noRefresh ? null : (
          <button type="button" className="input-btn widget-act act-1" title="Refresh now" aria-label="Refresh now" disabled={refreshing} {...stop}
            onClick={refresh}>
            <RefreshCw />
          </button>
        )}
        <button type="button" className="input-btn widget-act act-2" title="Card settings" aria-label="Card settings" {...stop}
          onClick={() => board.openSettings(cardId)}>
          <Settings2 />
        </button>
        <button type="button" className="input-btn widget-act act-3" title="Remove from this tab" aria-label={`Remove ${title} from this tab`} {...stop}
          onClick={() => { board.removeItem(cardId); notify(base === cardId ? 'Card removed, bring it back in Settings → Cards' : 'Card removed') }}>
          <X />
        </button>
      </div> : null}
      <div className={bodyClass.join(' ')} data-widget-body={cardId}>
        <CardBoundary resetKey={content} fallback={CARD_CRASH}>
          <card.Body />
        </CardBoundary>
      </div>
    </CardIdContext.Provider>
  )
}

// The tile is a real link; the remove button sits beside it, not inside it.
function BookmarkTileContent({ bookmarkId, gsId, editMode }: { bookmarkId: string; gsId: string; editMode: boolean }) {
  const board = useContext(BoardContext)!
  const bm = useStore((s) => s.config.bookmarks.find((b: any) => b.id === bookmarkId)) || getBookmark(bookmarkId)
  useEffect(() => {
    // the whole tile is the drag handle in edit mode
    const el = document.querySelector(`.grid-stack-item[gs-id="${gsId}"] .grid-stack-item-content`)
    el?.classList.add('bm-tile', 'drag-handle')
    return () => { el?.classList.remove('bm-tile', 'drag-handle') }
  }, [gsId])
  if (!bm) return null
  const label = bm.name || bm.url
  return (
    <>
      <a className="bm-inner" href={bm.url} target="_blank" rel="noopener noreferrer" title={bm.url} draggable={false}
        aria-label={bm.showName !== false && bm.name ? undefined : label}
        // while arranging, the tile is a drag handle, never a way off the page
        onClick={(e) => { if (editMode) e.preventDefault() }}>
        {bm.icon ? <img className="bm-icon" src={bm.icon} alt="" draggable={false} /> : <div className="bm-noicon" aria-hidden>{(bm.name || '?')[0]}</div>}
        {bm.showName !== false ? <span className="bm-name">{label}</span> : null}
      </a>
      <button type="button" className="input-btn widget-act act-3 bm-remove" title="Remove from this tab"
        aria-label={`Remove ${bm.name || 'bookmark'} from this tab`}
        onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); board.removeItem(gsId); notify('Removed from this tab, the bookmark stays in Settings → Dashboard') }}>
        <X />
      </button>
    </>
  )
}
