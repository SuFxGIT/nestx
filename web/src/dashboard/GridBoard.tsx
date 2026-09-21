// Gridstack wrapper: the grid itself stays imperative (all the hard-won
// behavior, 1px rows, columnMax=14, fit-to-content, height snapping, per-tab
// saves, ports unchanged), while card content renders into the items through
// React portals.
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { GridStack } from 'gridstack'
import 'gridstack/dist/gridstack.min.css'
import { RefreshCw, Settings2, X } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cardDef, baseCardId, CardIdContext, CommonCardSettings, useEntry } from './cards'
import { FieldGroup } from '@/components/ui/field'
import { Separator } from '@/components/ui/separator'
import { captureLayout, flushLayoutSave, queueLayoutSave } from '@/lib/layout'
import { runTask } from '@/lib/api'
import {
  GRID_CELL, GRID_MARGIN, GRID_MIN_ROWS,
  useStore, cardSetting, currentColumns, currentGridPrefs, currentRowSnap, getBookmark, notify, refreshData,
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
      float: prefs.compaction === 'none',
      resizable: { handles: prefs.resize === 'all' ? 'se,sw,ne,nw' : 'se' },
      staticGrid: !editMode,
      handle: '.drag-handle',
      // columnMax MUST match the configured column count: responsive mode
      // derives the count from it (default 12), silently overriding `column`.
      columnOpts: { breakpointForWindow: true, columnMax: columns, breakpoints: [{ w: 720, c: 1 }] },
    } as any, host)
    gridRef.current = grid

    // attach one frame late so load-time packing never overwrites the saved layout
    requestAnimationFrame(() => {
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
        try { grid.update(helper, { x: desired }) } catch {}
        if (orig && !node._orig) node._orig = orig
      })
    }
    document.addEventListener('pointermove', trackHelper)
    document.addEventListener('mousemove', trackHelper)
    const correctDrop = (_e: any, elItem: any) => {
      const node = elItem && elItem.gridstackNode
      if (lastDragLeft == null || !node) { lastDragLeft = null; return }
      const hostRect = host.getBoundingClientRect()
      const cw = grid.cellWidth()
      const desired = Math.max(0, Math.min(columns - node.w, Math.round((lastDragLeft - hostRect.left) / cw)))
      lastDragLeft = null
      if (desired !== node.x) grid.update(elItem, { x: desired })
    }
    const settle = (_e: any, elItem: any) => {
      const node = elItem && elItem.gridstackNode
      const id = (node && node.id) || (elItem && elItem.getAttribute && elItem.getAttribute('gs-id'))
      setTimeout(() => {
        if (id && !String(id).startsWith('bm-') && cardSetting(id, 'fitContent', false) === true) fitCardById(id)
        else snapCard(grid, elItem)
      }, 60)
    }
    // while a card moves, nothing on the page may be selected: a selection
    // sweeping under the pointer fights the drag and stutters it
    const lockSelection = () => {
      document.body.classList.add('nx-dragging')
      try { window.getSelection()?.removeAllRanges() } catch {}
    }
    grid.on('dragstart', lockSelection as any)
    grid.on('resizestart', lockSelection as any)
    grid.on('resizestop', ((e: any, elItem: any) => { document.body.classList.remove('nx-dragging'); settle(e, elItem) }) as any)
    // gridstack keeps ONE handler per event name, so dragstop must do both
    grid.on('dragstop', ((e: any, elItem: any) => { document.body.classList.remove('nx-dragging'); correctDrop(e, elItem); settle(e, elItem) }) as any)

    setMounts(items)
    return () => {
      if (correcting) cancelAnimationFrame(correcting)
      document.removeEventListener('pointermove', trackHelper)
      document.removeEventListener('mousemove', trackHelper)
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

  function fitCardById(cardId: string) {
    const grid = gridRef.current
    if (!grid || cardSetting(cardId, 'fitContent', false) !== true) return
    const itemEl = hostRef.current?.querySelector(`.grid-stack-item[gs-id="${cardId}"]`) as any
    if (!itemEl) return
    // never resize anything while an interaction is live, it displaces the placeholder
    if (hostRef.current?.querySelector('.ui-draggable-dragging, .ui-resizable-resizing')) return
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
  function unfitCardById(cardId: string) {
    const grid = gridRef.current
    const itemEl = hostRef.current?.querySelector(`.grid-stack-item[gs-id="${cardId}"]`) as any
    const node = itemEl?.gridstackNode
    if (!grid || !node || (node.minH ?? 0) >= GRID_MIN_ROWS) return
    grid.update(itemEl, { minH: GRID_MIN_ROWS, h: Math.max(node.h || 0, GRID_MIN_ROWS) })
  }

  const api: BoardApi = {
    grid: () => gridRef.current,
    removeItem: (gsId) => {
      const grid = gridRef.current
      const itemEl = hostRef.current?.querySelector(`.grid-stack-item[gs-id="${gsId}"]`)
      if (!grid || !itemEl) return
      grid.removeWidget(itemEl as any)
      queueLayoutSave(grid)
    },
    fitCard: fitCardById,
    unfitCard: unfitCardById,
    openSettings: (cardId) => setSettingsCard(cardId),
  }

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

function CardShell({ cardId, editMode }: { cardId: string; editMode: boolean }) {
  const board = useContext(BoardContext)!
  // cardId is this copy's id; base is the card type, which names the task
  const base = baseCardId(cardId) || cardId
  const card = cardDef(cardId)!
  const entry = useEntry(card.refreshTask || base)
  const mode = useStore((s) => cardSetting(cardId, 'viewMode', ''))
  const fit = useStore((s) => cardSetting(cardId, 'fitContent', false) === true)
  const title = useStore((s) => cardSetting(cardId, 'title', '') || card.title)
  const hideHeader = useStore((s) => cardSetting(cardId, 'hideHeader', false) === true)
  // any other setting can change the body's height too (a metric toggled off,
  // a different look-ahead); a string signature keeps the store's version
  // counter pattern honest
  const settingsSig = useStore((s) => JSON.stringify(s.config.cards[cardId] || null))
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

  // fit-to-content re-measures whenever data, mode, settings, or the toggle
  // change, and on edit mode, which brings a hidden header back
  useLayoutEffect(() => {
    if (fit) queueMicrotask(() => board.fitCard(cardId))
    else queueMicrotask(() => board.unfitCard(cardId))
  }, [entry, mode, fit, settingsSig, editMode])

  const stop = { onPointerDown: (e: any) => e.stopPropagation(), onMouseDown: (e: any) => e.stopPropagation(), onTouchStart: (e: any) => e.stopPropagation() }

  return (
    <CardIdContext.Provider value={cardId}>
      {headerShown ? <div className={'widget-head drag-handle' + (hideHeader ? ' head-hidden' : '')}>
        <span className="widget-title">{title}</span>
        <span className="widget-count">{card.Count ? <card.Count /> : null}</span>
        <span className="widget-spacer" />
        {card.HeaderAction && !editMode ? <card.HeaderAction /> : null}
        {card.noRefresh ? null : (
          <button type="button" className="input-btn widget-act act-1" title="Refresh now" aria-label="Refresh now" disabled={refreshing} {...stop}
            onClick={async () => {
              setRefreshing(true)
              try { await runTask(card.refreshTask || base); await refreshData() } finally { setRefreshing(false) }
            }}>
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
        <card.Body />
      </div>
    </CardIdContext.Provider>
  )
}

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
  const open = () => { if (!editMode) window.open(bm.url, '_blank', 'noopener') }
  return (
    <div className="bm-inner" role="link" tabIndex={0} title={bm.url} onClick={open}
      onKeyDown={(e) => { if (e.key === 'Enter') open() }}>
      {bm.icon ? <img className="bm-icon" src={bm.icon} alt="" draggable={false} /> : <div className="bm-noicon">{(bm.name || '?')[0]}</div>}
      {bm.showName !== false ? <span className="bm-name">{bm.name || bm.url}</span> : null}
      <button type="button" className="input-btn widget-act act-3 bm-remove" title="Remove from this tab"
        aria-label={`Remove ${bm.name || 'bookmark'} from this tab`}
        onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); board.removeItem(gsId); notify('Removed from this tab, the bookmark stays in Settings → Dashboard') }}>
        <X />
      </button>
    </div>
  )
}
