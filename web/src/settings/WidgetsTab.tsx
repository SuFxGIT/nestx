import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { Draft } from './SettingsPage'

export function WidgetsTab({ draft, setDraft, markDirty }: { draft: Draft; setDraft: (d: Draft) => void; markDirty: () => void }) {
  const w = draft.widgets

  const patch = (id: string, fields: any) => {
    setDraft({ ...draft, widgets: { ...w, [id]: { ...w[id], ...fields } } })
    markDirty()
  }

  return (
    <>
      <p className="integrations-note">Widgets live in the top bar on every page. Flip one on, tune it, then save.</p>
      <div className="task-list">
        <div className="widget-row">
          <div className="widget-row-head">
            <div className="task-info">
              <div className="card-title">Search bar</div>
              <div className="card-sub">Type, press Enter, and the search opens in a new tab</div>
            </div>
            <Switch checked={w.search.enabled} onCheckedChange={(v: boolean) => patch('search', { enabled: v })} />
          </div>
          {w.search.enabled && (
            <div className="widget-row-body">
              <div className="field grow">
                <label>Redirect URL</label>
                <Input type="url" value={w.search.url} spellCheck={false} placeholder="https://www.google.com/search?q="
                  onChange={(e) => patch('search', { url: e.target.value.trim() })} />
              </div>
              <div className="field grow">
                <label>Placeholder text</label>
                <Input type="text" value={w.search.placeholder} placeholder="Search the web…"
                  onChange={(e) => patch('search', { placeholder: e.target.value })} />
              </div>
              <p className="field-hint">Search terms are appended to the URL, or replace {'{query}'} if it appears.</p>
            </div>
          )}
        </div>

        <div className="widget-row">
          <div className="widget-row-head">
            <div className="task-info">
              <div className="card-title">Weather</div>
              <div className="card-sub">Current conditions from Open-Meteo — no API key needed</div>
            </div>
            <Switch checked={w.weather.enabled} onCheckedChange={(v: boolean) => patch('weather', { enabled: v })} />
          </div>
          {w.weather.enabled && (
            <div className="widget-row-body">
              <div className="field grow">
                <label>Location</label>
                <Input type="text" value={w.weather.location} placeholder="e.g. Amsterdam" spellCheck={false}
                  onChange={(e) => patch('weather', { location: e.target.value })} />
              </div>
              <div className="field">
                <label>Units</label>
                <ToggleGroup value={[w.weather.units]} onValueChange={(v: any[]) => { if (v[0]) patch('weather', { units: v[0] }) }}>
                  <ToggleGroupItem value="celsius">°C</ToggleGroupItem>
                  <ToggleGroupItem value="fahrenheit">°F</ToggleGroupItem>
                </ToggleGroup>
              </div>
            </div>
          )}
        </div>

        <div className="widget-row">
          <div className="widget-row-head">
            <div className="task-info">
              <div className="card-title">Date &amp; time</div>
              <div className="card-sub">A clock in the top bar, in your device’s format</div>
            </div>
            <Switch checked={w.datetime.enabled} onCheckedChange={(v: boolean) => patch('datetime', { enabled: v })} />
          </div>
        </div>

        <div className="widget-row">
          <div className="widget-row-head">
            <div className="task-info">
              <div className="card-title">Greeting</div>
              <div className="card-sub">A line of your own next to the wordmark — also editable right in the top bar while editing the dashboard</div>
            </div>
            <Switch checked={w.greeting.enabled} onCheckedChange={(v: boolean) => patch('greeting', { enabled: v })} />
          </div>
          {w.greeting.enabled && (
            <div className="widget-row-body">
              <div className="field grow">
                <label>Greeting text</label>
                <Input type="text" value={w.greeting.text} placeholder="Welcome home"
                  onChange={(e) => patch('greeting', { text: e.target.value })} />
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  )
}
