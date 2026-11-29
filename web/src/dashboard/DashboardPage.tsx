import { GridBoard } from './GridBoard'
import { cardDef } from './cards'
import { flushLayoutSave } from '@/lib/layout'
import { useStore, useNarrow, currentDashboards, activeDashboard, setActiveDashboard, getBookmark } from '@/lib/store'

export function DashboardPage() {
  const editMode = useStore((s) => s.editMode)
  useStore((s) => s.config.dashboards) // re-render on layout membership changes
  useStore((s) => s.config.bookmarks)
  useStore((s) => s.activeDashId)
  const epoch = useStore((s) => s.layoutEpoch)
  // a phone-width window shows the one-column view, which is never edited
  const narrow = useNarrow()
  const editing = editMode && !narrow
  const dashboards = currentDashboards()
  const active = activeDashboard()

  const layout = active.layout.filter((item: any) =>
    cardDef(item.id) || (item.id.startsWith('bm-') && getBookmark(item.id.slice(3))))

  const select = (id: string) => {
    if (id === active.id) return
    flushLayoutSave()
    setActiveDashboard(id)
  }

  return (
    <main className={'view' + (editing ? ' editing' : '')}>
      {(dashboards.length > 1 || editing) && (
        <div className="dash-tabs" role="tablist" aria-label="Dashboards"
          onKeyDown={(e) => {
            if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
            const i = dashboards.findIndex((d) => d.id === active.id)
            const next = dashboards[(i + (e.key === 'ArrowRight' ? 1 : dashboards.length - 1)) % dashboards.length]
            select(next.id)
            requestAnimationFrame(() => (document.getElementById(`dash-tab-${next.id}`) as HTMLElement | null)?.focus())
          }}>
          {dashboards.map((d) => (
            <button
              key={d.id}
              id={`dash-tab-${d.id}`}
              type="button"
              role="tab"
              className={'dash-tab' + (d.id === active.id ? ' active' : '')}
              aria-selected={d.id === active.id}
              aria-controls="dash-panel"
              tabIndex={d.id === active.id ? 0 : -1}
              onClick={() => select(d.id)}
            >
              {d.name}
            </button>
          ))}
        </div>
      )}
      <div id="dash-panel" role={dashboards.length > 1 || editing ? 'tabpanel' : undefined}
        aria-labelledby={dashboards.length > 1 || editing ? `dash-tab-${active.id}` : undefined}>
        <GridBoard key={`${active.id}:${epoch}`} layout={layout} editMode={editing} />
      </div>
    </main>
  )
}
