import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { Draft } from './SettingsPage'

function WidgetCard({ title, description, enabled, onToggle, children }: {
  title: string; description: string; enabled: boolean; onToggle: (v: boolean) => void; children?: any
}) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
        <CardAction><Switch checked={enabled} onCheckedChange={onToggle} aria-label={`Enable ${title}`} /></CardAction>
      </CardHeader>
      {enabled && children ? <CardContent>{children}</CardContent> : null}
    </Card>
  )
}

export function WidgetsTab({ draft, setDraft, markDirty }: { draft: Draft; setDraft: (d: Draft) => void; markDirty: () => void }) {
  const w = draft.widgets

  const patch = (id: string, fields: any) => {
    setDraft({ ...draft, widgets: { ...w, [id]: { ...w[id], ...fields } } })
    markDirty()
  }

  return (
    <>
      <p className="text-muted-foreground -mb-1 text-[13px]">Widgets live in the top bar on every page. Flip one on, tune it, then save.</p>

      <div className="grid items-start gap-3 xl:grid-cols-2">
      <WidgetCard title="Search bar" description="Type, press Enter, and the search opens in a new tab"
        enabled={w.search.enabled} onToggle={(v) => patch('search', { enabled: v })}>
        <FieldGroup className="gap-3">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="search-url">Redirect URL</FieldLabel>
              <Input id="search-url" type="url" value={w.search.url} spellCheck={false} placeholder="https://www.google.com/search?q="
                onChange={(e) => patch('search', { url: e.target.value.trim() })} />
            </Field>
            <Field>
              <FieldLabel htmlFor="search-ph">Placeholder text</FieldLabel>
              <Input id="search-ph" value={w.search.placeholder} placeholder="Search the web…"
                onChange={(e) => patch('search', { placeholder: e.target.value })} />
            </Field>
          </div>
          <FieldDescription>Search terms are appended to the URL, or replace {'{query}'} if it appears.</FieldDescription>
        </FieldGroup>
      </WidgetCard>

      <WidgetCard title="Weather" description="Current conditions from Open-Meteo — no API key needed"
        enabled={w.weather.enabled} onToggle={(v) => patch('weather', { enabled: v })}>
        <div className="flex flex-wrap items-end gap-4">
          <Field className="min-w-56 flex-1">
            <FieldLabel htmlFor="weather-loc">Location</FieldLabel>
            <Input id="weather-loc" value={w.weather.location} placeholder="e.g. Amsterdam" spellCheck={false}
              onChange={(e) => patch('weather', { location: e.target.value })} />
          </Field>
          <Field className="w-fit">
            <FieldLabel>Units</FieldLabel>
            <ToggleGroup variant="outline" size="sm" value={[w.weather.units]} onValueChange={(v: any[]) => { if (v[0]) patch('weather', { units: v[0] }) }}>
              <ToggleGroupItem value="celsius">°C</ToggleGroupItem>
              <ToggleGroupItem value="fahrenheit">°F</ToggleGroupItem>
            </ToggleGroup>
          </Field>
        </div>
      </WidgetCard>

      <WidgetCard title="Date & time" description="A clock in the top bar, in your device’s format"
        enabled={w.datetime.enabled} onToggle={(v) => patch('datetime', { enabled: v })} />

      <WidgetCard title="Greeting" description="A line of your own next to the wordmark — also editable right in the top bar while editing the dashboard"
        enabled={w.greeting.enabled} onToggle={(v) => patch('greeting', { enabled: v })}>
        <Field>
          <FieldLabel htmlFor="greeting-text">Greeting text</FieldLabel>
          <Input id="greeting-text" value={w.greeting.text} placeholder="Welcome home"
            onChange={(e) => patch('greeting', { text: e.target.value })} />
        </Field>
      </WidgetCard>
      </div>
    </>
  )
}
