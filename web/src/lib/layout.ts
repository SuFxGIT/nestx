// Layout persistence: serialized at gridstack change time (keyed by dashboard
// id) so tab switches can't cross-save; only the POST is debounced. Only
// changes made in edit mode are captured; fit-to-content height changes
// outside it are a view of the saved layout, never a save. The server stores
// the dashboards array whole, so the save posts every tab with only the
// changed one replaced. flush runs on navigation/Done; pagehide sends any
// pending save with keepalive.
import { postConfigOnExit } from './api'
import {
  activeDashboard, currentColumns, currentDashboards, currentRevsFor, getState, resyncLayout, saveDashboards, setState,
} from './store'

let pendingLayout: { dashId: string; layout: any[] } | null = null
let saveTimer: any = null

function sameLayout(a: any[], b: any[]): boolean {
  if (a.length !== b.length) return false
  const byId = new Map(b.map((n) => [n.id, n]))
  return a.every((n) => {
    const m = byId.get(n.id)
    return !!m && m.x === n.x && m.y === n.y && m.w === n.w && m.h === n.h
  })
}

export function captureLayout(grid: any) {
  if (!grid || grid.getColumn() !== currentColumns()) return // never persist the squashed phone layout
  pendingLayout = {
    dashId: activeDashboard().id,
    layout: grid.save(false).map((n: any) => ({
      id: n.id, x: n.x || 0, y: n.y || 0, w: n.w || 1, h: n.h || 1,
    })),
  }
}

export function queueLayoutSave(grid: any) {
  if (!getState().editMode) return
  captureLayout(grid)
  clearTimeout(saveTimer)
  saveTimer = setTimeout(flushLayoutSave, 600)
}

// the dashboards to post: every tab as saved, the changed one replaced; null
// when nothing actually moved
function takePending(): any[] | null {
  if (!pendingLayout) return null
  const { dashId, layout } = pendingLayout
  pendingLayout = null
  const dashboards = currentDashboards()
  const target = dashboards.find((d) => d.id === dashId)
  if (!target || sameLayout(target.layout, layout)) return null
  return dashboards.map((d) => (d.id === dashId ? { ...d, layout } : d))
}

export async function flushLayoutSave(): Promise<void> {
  clearTimeout(saveTimer)
  if (!pendingLayout) return
  // mid-drag saves re-render React under the pointer; wait for the drop
  if (document.querySelector('.ui-draggable-dragging, .ui-resizable-resizing')) {
    saveTimer = setTimeout(flushLayoutSave, 400)
    return
  }
  const dashboards = takePending()
  if (!dashboards) return
  // optimistic, so an immediate re-render shows the new positions
  const s = getState()
  setState({ config: { ...s.config, dashboards } })
  // the error is on the status line already; put the saved layout back on screen
  if (!(await saveDashboards(dashboards))) await resyncLayout()
}

export function registerBeacon() {
  window.addEventListener('pagehide', () => {
    const dashboards = takePending()
    if (!dashboards) return
    postConfigOnExit({ dashboards }, currentRevsFor(['dashboards']))
  })
}
