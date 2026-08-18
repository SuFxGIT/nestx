import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Trash2 } from 'lucide-react'
import {
  useStore, getState, currentDashboards, saveDashboards, placeInLayout, uid, BOOKMARK_SIZE,
} from '@/lib/store'

export function DashboardTab() {
  useStore((s) => s.config)
  const dashboards = currentDashboards()
  const bookmarks = getState().config.bookmarks as any[]

  const [newTab, setNewTab] = useState('')
  const [bmName, setBmName] = useState('')
  const [bmUrl, setBmUrl] = useState('')
  const [bmIcon, setBmIcon] = useState('')
  const [bmError, setBmError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const [addTarget, setAddTarget] = useState<Record<string, string>>({})

  const dashItems = Object.fromEntries(dashboards.map((d) => [d.id, d.name]))

  const tabLimit = dashboards.length >= 12

  const addTab = async () => {
    const name = newTab.trim().slice(0, 40)
    if (!name || tabLimit) return
    if (await saveDashboards([...currentDashboards(), { id: uid(), name, layout: [] }])) setNewTab('')
  }

  const renameTab = async (id: string, name: string) => {
    const trimmed = name.trim().slice(0, 40)
    if (!trimmed) return
    await saveDashboards(currentDashboards().map((x) => (x.id === id ? { ...x, name: trimmed } : x)))
  }

  const deleteTab = async (id: string) => {
    const all = currentDashboards()
    const victim = all.find((x) => x.id === id)
    if (!victim) return
    let targetLayout = all[0].layout
    for (const n of victim.layout) {
      if (targetLayout.some((t: any) => t.id === n.id)) continue
      targetLayout = placeInLayout(targetLayout, n.id, { w: n.w, h: n.h })
    }
    const next = all.filter((x) => x.id !== id).map((x, i) => (i === 0 ? { ...x, layout: targetLayout } : x))
    if (await saveDashboards(next)) {
      try { if (localStorage.getItem('nestx-dash') === id) localStorage.removeItem('nestx-dash') } catch {}
    }
  }

  const pickIcon = (file: File | undefined) => {
    setBmError('')
    if (!file) return
    if (file.size > 150 * 1024) {
      setBmError('Pick an image under 150 KB — favicons and small PNGs work best')
      if (fileRef.current) fileRef.current.value = ''
      return
    }
    const reader = new FileReader()
    reader.onload = () => setBmIcon(String(reader.result || ''))
    reader.readAsDataURL(file)
  }

  const addBookmark = async () => {
    const url = bmUrl.trim()
    if (!/^https?:\/\//i.test(url)) {
      setBmError('Enter a full URL, starting with http:// or https://')
      return
    }
    const next = [...getState().config.bookmarks, { id: uid(), name: bmName.trim().slice(0, 40), url, icon: bmIcon }]
    if (await saveDashboards(currentDashboards(), next)) {
      setBmName(''); setBmUrl(''); setBmIcon(''); setBmError('')
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <Card size="sm">
        <CardHeader>
          <CardTitle>Tabs</CardTitle>
          <CardDescription>Dashboard tabs appear as a strip above the grid. Renaming saves as you leave the field.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {dashboards.map((d, index) => (
            <div key={d.id} className="flex items-end gap-2">
              <Field className="flex-1">
                <FieldLabel htmlFor={`tab-${d.id}`}>{index === 0 ? 'Default tab (cannot be deleted)' : 'Tab name'}</FieldLabel>
                <Input id={`tab-${d.id}`} defaultValue={d.name}
                  onBlur={(e) => { if (e.target.value.trim() !== d.name) renameTab(d.id, e.target.value) }}
                  onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLElement).blur() }} />
              </Field>
              {index !== 0 && (
                <Button variant="outline" size="icon" aria-label={`Delete ${d.name}`} title="Delete tab (its cards move to the default tab)"
                  onClick={() => deleteTab(d.id)}>
                  <Trash2 />
                </Button>
              )}
            </div>
          ))}
          <Separator className="my-1" />
          <div className="flex items-end gap-2">
            <Field className="flex-1">
              <FieldLabel htmlFor="new-tab">Add a tab</FieldLabel>
              <Input id="new-tab" value={newTab} placeholder="e.g. Media" onChange={(e) => setNewTab(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') addTab() }} />
            </Field>
            <Button onClick={addTab} disabled={!newTab.trim() || tabLimit} title={tabLimit ? 'That’s the limit — 12 tabs' : undefined}>Add tab</Button>
          </div>
        </CardContent>
      </Card>

      <Card size="sm">
        <CardHeader>
          <CardTitle>Bookmarks</CardTitle>
          <CardDescription>An icon-and-link tile you can place on any tab. It opens in a new browser tab.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-col gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="bm-name">Name</FieldLabel>
                <Input id="bm-name" value={bmName} placeholder="e.g. Unraid" onChange={(e) => setBmName(e.target.value)} />
              </Field>
              <Field>
                <FieldLabel htmlFor="bm-url">URL</FieldLabel>
                <Input id="bm-url" type="url" value={bmUrl} placeholder="https://192.168.1.10" spellCheck={false}
                  onChange={(e) => { setBmUrl(e.target.value); setBmError('') }} />
              </Field>
            </div>
            <div className="flex items-end gap-2">
              <span className="bg-muted grid size-8 shrink-0 place-items-center overflow-hidden rounded-md border font-mono text-xs">
                {bmIcon ? <img src={bmIcon} alt="" className="size-full object-contain" /> : '?'}
              </span>
              <Field className="flex-1">
                <FieldLabel htmlFor="bm-icon">Icon (optional, under 150 KB)</FieldLabel>
                <Input ref={fileRef} id="bm-icon" type="file" accept="image/*" onChange={(e) => pickIcon(e.target.files?.[0])} />
              </Field>
              <Button onClick={addBookmark} disabled={!bmUrl.trim()}>Add bookmark</Button>
            </div>
            {bmError ? <p className="text-destructive text-sm">{bmError}</p> : null}
          </div>

          {bookmarks.length ? <Separator /> : null}
          {bookmarks.map((bm) => (
            <div key={bm.id} className="flex items-center gap-3">
              <span className="bg-muted grid size-8 shrink-0 place-items-center overflow-hidden rounded-md border font-mono text-xs">
                {bm.icon ? <img src={bm.icon} alt="" className="size-full object-contain" /> : (bm.name || '?')[0]}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{bm.name || bm.url}</div>
                <div className="text-muted-foreground truncate text-xs">{bm.url}</div>
              </div>
              <Select
                items={dashItems}
                value={addTarget[bm.id] || dashboards[0].id}
                onValueChange={(v: any) => setAddTarget((t) => ({ ...t, [bm.id]: v }))}
              >
                <SelectTrigger className="w-32" aria-label="Which tab to add it to"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {dashboards.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                  </SelectGroup>
                </SelectContent>
              </Select>
              {(() => {
                const dashId = addTarget[bm.id] || dashboards[0].id
                const placed = dashboards.find((d) => d.id === dashId)?.layout.some((n: any) => n.id === `bm-${bm.id}`)
                return (
                  <Button variant="outline" disabled={placed} title={placed ? 'Already on that tab' : undefined} onClick={async () => {
                    await saveDashboards(currentDashboards().map((d) => d.id === dashId
                      ? { ...d, layout: placeInLayout(d.layout, `bm-${bm.id}`, BOOKMARK_SIZE) }
                      : d))
                  }}>Add</Button>
                )
              })()}
              <Button variant="outline" size="icon" aria-label={`Delete ${bm.name || 'bookmark'}`} title="Delete bookmark"
                onClick={async () => {
                  await saveDashboards(currentDashboards(), getState().config.bookmarks.filter((b: any) => b.id !== bm.id))
                }}>
                <Trash2 />
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
