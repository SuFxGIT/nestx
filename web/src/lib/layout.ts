// Layout persistence: serialized at gridstack change time (keyed by dashboard
// id) so tab switches can't cross-save; only the POST is debounced. flush runs
// on navigation/Done; pagehide fires pending saves via sendBeacon.
import { activeDashboard, currentColumns, currentDashboards, saveDashboards, getState, setState } from './store'

let pendingLayout: { dashId: string; layout: any[] } | null = null
let saveTimer: any = null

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
  captureLayout(grid)
  clearTimeout(saveTimer)
  saveTimer = setTimeout(flushLayoutSave, 600)
}

export async function flushLayoutSave() {
  clearTimeout(saveTimer)
  if (!pendingLayout) return
  // mid-drag saves re-render React under the pointer; wait for the drop
  if (document.querySelector('.ui-draggable-dragging, .ui-resizable-resizing')) {
    saveTimer = setTimeout(flushLayoutSave, 400)
    return
  }
  const { dashId, layout } = pendingLayout
  pendingLayout = null
  const dashboards = currentDashboards().map((d) => (d.id === dashId ? { ...d, layout } : d))
  // optimistic, so an immediate re-render shows the new positions
  const s = getState()
  setState({ config: { ...s.config, dashboards } })
  await saveDashboards(dashboards)
}

export function registerBeacon() {
  window.addEventListener('pagehide', () => {
    if (!pendingLayout) return
    const { dashId, layout } = pendingLayout
    pendingLayout = null
    const dashboards = currentDashboards().map((d) => (d.id === dashId ? { ...d, layout } : d))
    try {
      navigator.sendBeacon('/api/config', new Blob([JSON.stringify({ dashboards })], { type: 'application/json' }))
    } catch {}
  })
}
