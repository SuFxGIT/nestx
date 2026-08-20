import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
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

      <div className="flex max-w-3xl flex-col gap-3">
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

      <WidgetCard title="Weather" description="Current conditions from Open-Meteo, no API key needed"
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

      <WidgetCard title="Date & time" description="A clock in the top bar; Auto follows your device's format"
        enabled={w.datetime.enabled} onToggle={(v) => patch('datetime', { enabled: v })}>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-6">
            <Field className="w-fit">
              <FieldLabel>Time format</FieldLabel>
              <ToggleGroup variant="outline" size="sm" value={[w.datetime.timeFormat || 'auto']} onValueChange={(v: any[]) => { if (v[0]) patch('datetime', { timeFormat: v[0] }) }}>
                <ToggleGroupItem value="auto">Auto</ToggleGroupItem>
                <ToggleGroupItem value="12">12-hour</ToggleGroupItem>
                <ToggleGroupItem value="24">24-hour</ToggleGroupItem>
              </ToggleGroup>
            </Field>
            <label className="flex h-7 cursor-pointer items-center gap-2 text-[13px]">
              <Checkbox checked={w.datetime.seconds === true} onCheckedChange={(v: boolean) => patch('datetime', { seconds: v })} />
              Show seconds
            </label>
          </div>
          <Field className="w-fit">
            <FieldLabel>Date format</FieldLabel>
            <ToggleGroup variant="outline" size="sm" value={[w.datetime.dateFormat || 'auto']} onValueChange={(v: any[]) => { if (v[0]) patch('datetime', { dateFormat: v[0] }) }}>
              <ToggleGroupItem value="auto">Wed, Aug 20</ToggleGroupItem>
              <ToggleGroupItem value="long">Wednesday, August 20</ToggleGroupItem>
              <ToggleGroupItem value="numeric">8/20/2026</ToggleGroupItem>
              <ToggleGroupItem value="iso">2026-08-20</ToggleGroupItem>
              <ToggleGroupItem value="none">No date</ToggleGroupItem>
            </ToggleGroup>
            <FieldDescription>Auto and the numeric form follow your device's language and order.</FieldDescription>
          </Field>
        </div>
      </WidgetCard>

      <WidgetCard title="Greeting" description="A line of your own next to the wordmark, also editable right in the top bar while editing the dashboard"
        enabled={w.greeting.enabled} onToggle={(v) => patch('greeting', { enabled: v })}>
        <div className="flex flex-col gap-4">
          <Field>
            <FieldLabel htmlFor="greeting-text">Greeting text</FieldLabel>
            <Input id="greeting-text" value={w.greeting.text} placeholder="Welcome home"
              onChange={(e) => patch('greeting', { text: e.target.value })} />
          </Field>
          <div className="flex flex-wrap gap-6">
            <Field className="w-fit">
              <FieldLabel>Font</FieldLabel>
              <ToggleGroup variant="outline" size="sm" value={[w.greeting.font || 'sans']} onValueChange={(v: any[]) => { if (v[0]) patch('greeting', { font: v[0] }) }}>
                <ToggleGroupItem value="sans">Sans</ToggleGroupItem>
                <ToggleGroupItem value="serif">Serif</ToggleGroupItem>
                <ToggleGroupItem value="mono">Mono</ToggleGroupItem>
                <ToggleGroupItem value="script">Script</ToggleGroupItem>
              </ToggleGroup>
            </Field>
            <Field className="w-fit">
              <FieldLabel>Size</FieldLabel>
              <ToggleGroup variant="outline" size="sm" value={[w.greeting.size || 'md']} onValueChange={(v: any[]) => { if (v[0]) patch('greeting', { size: v[0] }) }}>
                <ToggleGroupItem value="sm">S</ToggleGroupItem>
                <ToggleGroupItem value="md">M</ToggleGroupItem>
                <ToggleGroupItem value="lg">L</ToggleGroupItem>
                <ToggleGroupItem value="xl">XL</ToggleGroupItem>
              </ToggleGroup>
            </Field>
            <Field className="w-fit">
              <FieldLabel>Effect</FieldLabel>
              <ToggleGroup variant="outline" size="sm" value={[w.greeting.effect || 'none']} onValueChange={(v: any[]) => { if (v[0]) patch('greeting', { effect: v[0] }) }}>
                <ToggleGroupItem value="none">None</ToggleGroupItem>
                <ToggleGroupItem value="accent">Accent</ToggleGroupItem>
                <ToggleGroupItem value="gradient">Gradient</ToggleGroupItem>
                <ToggleGroupItem value="glow">Glow</ToggleGroupItem>
              </ToggleGroup>
            </Field>
          </div>
          <div className="text-muted-foreground text-xs">
            Preview: <span className={`tw-greeting tw-g-${w.greeting.font || 'sans'} tw-g-${w.greeting.size || 'md'} tw-g-${w.greeting.effect || 'none'}`}>{w.greeting.text || 'Welcome home'}</span>
          </div>
        </div>
      </WidgetCard>
      </div>
    </>
  )
}
