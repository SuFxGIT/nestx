import { Button } from '@/components/ui/button'
import { NestSvg } from '@/lib/icons'
import { GridBoard } from './GridBoard'
import { CARDS } from './cards'
import { flushLayoutSave } from '@/lib/layout'
import { useStore, currentDashboards, activeDashboard, setActiveDashboard, getBookmark } from '@/lib/store'

export function DashboardPage() {
  const editMode = useStore((s) => s.editMode)
  useStore((s) => s.config.dashboards) // re-render on layout membership changes
  useStore((s) => s.activeDashId)
  const dashboards = currentDashboards()
  const active = activeDashboard()

  const layout = active.layout.filter((item: any) =>
    CARDS[item.id] || (item.id.startsWith('bm-') && getBookmark(item.id.slice(3))))

  return (
    <main className={'view' + (editMode ? ' editing' : '')}>
      {(dashboards.length > 1 || editMode) && (
        <div className="dash-tabs">
          {dashboards.map((d) => (
            <button
              key={d.id}
              type="button"
              className={'dash-tab' + (d.id === active.id ? ' active' : '')}
              aria-pressed={d.id === active.id}
              onClick={() => {
                if (d.id === active.id) return
                flushLayoutSave()
                setActiveDashboard(d.id)
              }}
            >
              {d.name}
            </button>
          ))}
        </div>
      )}
      {layout.length ? (
        <GridBoard key={active.id} layout={layout} editMode={editMode} />
      ) : (
        <section className="roost">
          <NestSvg />
          <h1>Nothing on this tab</h1>
          <p>Use the + button in the top bar to add cards, or place a bookmark from Settings → Dashboard.</p>
          <Button onClick={() => document.getElementById('add-card-btn')?.click()}>Add a card</Button>
        </section>
      )}
    </main>
  )
}
