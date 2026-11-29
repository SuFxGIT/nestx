import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { ChevronDown, ChevronUp, Globe, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { uploadBookmarkIcon, BOOKMARK_ICON_MAX_MB } from '@/lib/api'
import {
  useStore, getState, currentDashboards, saveDashboards, placeInLayout, uid,
  cardSetting, saveCardSettings, deleteCardSettings, BOOKMARK_SIZE, DEFAULT_CARD_SIZE, SEARCH_CARD_SIZE,
} from '@/lib/store'
import { isIframeId, baseCardId } from '@/dashboard/cards'

// A dialog covers the status line, so a failed save is repeated inside it.
function saveError(): string {
  const st = getState().status
  return st && st.tone === 'error' ? st.message : 'Not saved, reload the page and try again'
}

type SearchBar = { id: string; url: string; placeholder: string }

// Search bars are instanced search cards; managed here like web pages, one
// dialog for adding (engine URL, placeholder, which tab) and for editing.
function SearchBarDialog({ bar, onClose }: { bar: SearchBar | null; onClose: () => void }) {
  const editing = !!bar
  const [url, setUrl] = useState(bar?.url || 'https://www.google.com/search?q=')
  const [placeholder, setPlaceholder] = useState(bar?.placeholder || '')
  const [tabId, setTabId] = useState(currentDashboards()[0].id)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    const trimmed = url.trim()
    if (!/^https?:\/\//i.test(trimmed)) {
      setError('Enter a full URL, starting with http:// or https://')
      return
    }
    setBusy(true)
    try {
      const patch = { url: trimmed, placeholder: placeholder.trim().slice(0, 60) }
      if (editing) {
        if (await saveCardSettings(bar.id, patch)) onClose()
        else setError(saveError())
        return
      }
      // settings first, then the placement: the server drops settings of a
      // copy that no tab shows. A fitted card hugs the one input line.
      const id = `search-${uid()}`
      const okSettings = await saveCardSettings(id, { ...patch, fitContent: true })
      const okPlace = okSettings && await saveDashboards(currentDashboards().map((d) => d.id === tabId
        ? { ...d, layout: placeInLayout(d.layout, id, SEARCH_CARD_SIZE) }
        : d))
      if (okPlace) onClose()
      else setError(saveError())
    } catch {
      setError('Not saved, reload the page and try again')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open: boolean) => { if (!open) onClose() }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{editing ? 'Edit search bar' : 'Add a search bar'}</DialogTitle></DialogHeader>
        <div className="flex flex-col gap-4">
          <Field>
            <FieldLabel htmlFor="sb-url">Search URL</FieldLabel>
            <Input id="sb-url" autoFocus type="url" value={url} placeholder="https://www.google.com/search?q=" spellCheck={false}
              onChange={(e) => { setUrl(e.target.value); setError('') }}
              onKeyDown={(e) => { if (e.key === 'Enter') submit() }} />
            <FieldDescription>Terms are appended, or replace {'{query}'}</FieldDescription>
            {error ? <p className="text-destructive text-sm" role="alert">{error}</p> : null}
          </Field>
          <Field>
            <FieldLabel htmlFor="sb-ph">Placeholder text</FieldLabel>
            <Input id="sb-ph" value={placeholder} maxLength={60} placeholder="Search the web…"
              onChange={(e) => setPlaceholder(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') submit() }} />
          </Field>
          {!editing ? (
            <Field className="w-fit">
              <FieldLabel>Add to tab</FieldLabel>
              <Select items={Object.fromEntries(currentDashboards().map((d) => [d.id, d.name]))} value={tabId} onValueChange={(v: any) => setTabId(v)}>
                <SelectTrigger className="w-40" aria-label="Which tab gets the search bar"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {currentDashboards().map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={busy || !url.trim()}>{editing ? 'Save' : 'Add search bar'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function BookmarkThumb({ icon, name, size = 'size-8' }: { icon?: string; name?: string; size?: string }) {
  return (
    <span className={`bg-muted grid ${size} shrink-0 place-items-center overflow-hidden rounded-md border font-mono text-xs`}>
      {icon ? <img src={icon} alt="" className="size-full object-contain" /> : (name || '?')[0]}
    </span>
  )
}

// One dialog handles both "Add a tab" and renaming an existing one.
function TabDialog({ tab, onClose }: { tab: any | null; onClose: () => void }) {
  const [name, setName] = useState(tab?.name || '')
  const editing = !!tab
  const tabLimit = !editing && currentDashboards().length >= 12

  const submit = async () => {
    const trimmed = name.trim().slice(0, 40)
    if (!trimmed || tabLimit) return
    const ok = editing
      ? await saveDashboards(currentDashboards().map((x) => (x.id === tab.id ? { ...x, name: trimmed } : x)))
      : await saveDashboards([...currentDashboards(), { id: uid(), name: trimmed, layout: [] }])
    if (ok) onClose()
  }

  return (
    <Dialog open onOpenChange={(open: boolean) => { if (!open) onClose() }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{editing ? 'Rename tab' : 'Add a tab'}</DialogTitle></DialogHeader>
        <Field>
          <FieldLabel htmlFor="tab-name">Tab name</FieldLabel>
          <Input id="tab-name" autoFocus value={name} placeholder="e.g. Media" maxLength={40}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') submit() }} />
          {tabLimit ? <FieldDescription>That’s the limit, 12 tabs.</FieldDescription> : null}
        </Field>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={!name.trim() || tabLimit}>{editing ? 'Save' : 'Add tab'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// Web pages are instanced iframe cards; managed here like bookmarks, one dialog
// for adding (URL + which tab) and for editing an existing page's URL.
function WebPageDialog({ page, onClose }: { page: { id: string; url: string } | null; onClose: () => void }) {
  const editing = !!page
  const [url, setUrl] = useState(page?.url || '')
  const [tabId, setTabId] = useState(currentDashboards()[0].id)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    const trimmed = url.trim()
    if (!/^https?:\/\//i.test(trimmed)) {
      setError('Enter a full URL, starting with http:// or https://')
      return
    }
    setBusy(true)
    try {
      if (editing) {
        if (await saveCardSettings(page.id, { url: trimmed })) onClose()
        else setError(saveError())
        return
      }
      const id = `iframe-${uid()}`
      const okSettings = await saveCardSettings(id, { url: trimmed })
      const okPlace = okSettings && await saveDashboards(currentDashboards().map((d) => d.id === tabId
        ? { ...d, layout: placeInLayout(d.layout, id, DEFAULT_CARD_SIZE) }
        : d))
      if (okPlace) onClose()
      else setError(saveError())
    } catch {
      setError('Not saved, reload the page and try again')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open: boolean) => { if (!open) onClose() }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{editing ? 'Edit web page' : 'Add a web page'}</DialogTitle></DialogHeader>
        <div className="flex flex-col gap-4">
          <Field>
            <FieldLabel htmlFor="wp-url">Web page URL</FieldLabel>
            <Input id="wp-url" autoFocus type="url" value={url} placeholder="https://grafana.local/d/home" spellCheck={false}
              onChange={(e) => { setUrl(e.target.value); setError('') }}
              onKeyDown={(e) => { if (e.key === 'Enter') submit() }} />
            <FieldDescription>Some sites refuse to be embedded</FieldDescription>
            {error ? <p className="text-destructive text-sm" role="alert">{error}</p> : null}
          </Field>
          {!editing ? (
            <Field className="w-fit">
              <FieldLabel>Add to tab</FieldLabel>
              <Select items={Object.fromEntries(currentDashboards().map((d) => [d.id, d.name]))} value={tabId} onValueChange={(v: any) => setTabId(v)}>
                <SelectTrigger className="w-40" aria-label="Which tab gets the web page"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {currentDashboards().map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={busy || !url.trim()}>{editing ? 'Save' : 'Add web page'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// One dialog handles adding a bookmark and editing an existing one, icon included.
function BookmarkDialog({ bm, onClose }: { bm: any | null; onClose: () => void }) {
  const editing = !!bm
  const [name, setName] = useState(bm?.name || '')
  const [url, setUrl] = useState(bm?.url || '')
  const [icon, setIcon] = useState<string>(bm?.icon || '')
  const [showName, setShowName] = useState<boolean>(bm ? bm.showName !== false : true)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string>('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const pickFile = (f: File | undefined) => {
    setError('')
    if (!f) return
    if (f.size > BOOKMARK_ICON_MAX_MB * 1024 * 1024) {
      setError(`That image is too large, try a PNG, JPG or WebP under ${BOOKMARK_ICON_MAX_MB} MB`)
      if (fileRef.current) fileRef.current.value = ''
      return
    }
    setFile(f)
    const reader = new FileReader()
    reader.onload = () => setPreview(String(reader.result || ''))
    reader.readAsDataURL(f)
  }

  const clearIcon = () => {
    setIcon(''); setFile(null); setPreview(''); setError('')
    if (fileRef.current) fileRef.current.value = ''
  }

  const submit = async () => {
    const trimmedUrl = url.trim()
    if (!/^https?:\/\//i.test(trimmedUrl)) {
      setError('Enter a full URL, starting with http:// or https://')
      return
    }
    setBusy(true)
    try {
      const id = bm?.id || uid()
      let finalIcon = icon
      if (file) {
        const up = await uploadBookmarkIcon(id, file)
        if (!up.ok || !up.url) { setError(up.error || `Upload failed, try a PNG, JPG or WebP under ${BOOKMARK_ICON_MAX_MB} MB`); return }
        finalIcon = up.url
      }
      const entry = { id, name: name.trim().slice(0, 40), showName, url: trimmedUrl, icon: finalIcon }
      const bookmarks = editing
        ? getState().config.bookmarks.map((b: any) => (b.id === id ? entry : b))
        : [...getState().config.bookmarks, entry]
      if (await saveDashboards(currentDashboards(), bookmarks)) onClose()
      else setError(saveError())
    } catch {
      setError('Not saved, reload the page and try again')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open: boolean) => { if (!open) onClose() }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{editing ? 'Edit bookmark' : 'Add a bookmark'}</DialogTitle></DialogHeader>
        <div className="flex flex-col gap-4">
          <Field>
            <FieldLabel htmlFor="bm-name">Name</FieldLabel>
            <Input id="bm-name" autoFocus value={name} placeholder="e.g. Unraid" maxLength={40} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="bm-url">URL</FieldLabel>
            <Input id="bm-url" type="url" value={url} placeholder="https://192.168.1.10" spellCheck={false}
              onChange={(e) => { setUrl(e.target.value); setError('') }}
              onKeyDown={(e) => { if (e.key === 'Enter') submit() }} />
          </Field>
          <div className="flex items-end gap-3">
            <BookmarkThumb icon={preview || icon} name={name} size="size-9" />
            <Field className="flex-1">
              <FieldLabel htmlFor="bm-icon">Icon</FieldLabel>
              <Input ref={fileRef} id="bm-icon" type="file" accept="image/*" onChange={(e) => pickFile(e.target.files?.[0])} />
              <FieldDescription>PNG, JPEG, WebP, GIF, or ICO</FieldDescription>
            </Field>
            {(icon || preview) ? <Button variant="ghost" size="sm" onClick={clearIcon}>Remove icon</Button> : null}
          </div>
          <div className="flex items-center justify-between gap-6">
            <div>
              <div className="text-[13px] font-medium">Show name</div>
              <p className="text-muted-foreground text-xs">Name under the icon</p>
            </div>
            <Switch checked={showName} onCheckedChange={(v: boolean) => setShowName(v)} />
          </div>
          {error ? <p className="text-destructive text-sm" role="alert">{error}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={busy || !url.trim()}>{busy ? 'Saving…' : editing ? 'Save' : 'Add bookmark'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function DashboardTab() {
  useStore((s) => s.config)
  const dashboards = currentDashboards()
  const bookmarks = getState().config.bookmarks as any[]

  const [tabDialog, setTabDialog] = useState<{ tab: any | null } | null>(null)
  const [bmDialog, setBmDialog] = useState<{ bm: any | null } | null>(null)
  const [wpDialog, setWpDialog] = useState<{ page: { id: string; url: string } | null } | null>(null)
  const [sbDialog, setSbDialog] = useState<{ bar: SearchBar | null } | null>(null)
  const [addTarget, setAddTarget] = useState<Record<string, string>>({})

  // every iframe instance placed on any tab, with the tabs it lives on
  const webPages: { id: string; url: string; tabs: string[] }[] = []
  for (const d of dashboards) {
    for (const n of d.layout) {
      if (!isIframeId(n.id)) continue
      const existing = webPages.find((p) => p.id === n.id)
      if (existing) existing.tabs.push(d.name)
      else webPages.push({ id: n.id, url: cardSetting(n.id, 'url', ''), tabs: [d.name] })
    }
  }

  // every search card placed on any tab, with the tabs it lives on
  const searchBars: (SearchBar & { tabs: string[] })[] = []
  for (const d of dashboards) {
    for (const n of d.layout) {
      if (baseCardId(n.id) !== 'search') continue
      const existing = searchBars.find((b) => b.id === n.id)
      if (existing) existing.tabs.push(d.name)
      else searchBars.push({ id: n.id, url: cardSetting(n.id, 'url', ''), placeholder: cardSetting(n.id, 'placeholder', ''), tabs: [d.name] })
    }
  }

  const dashItems = Object.fromEntries(dashboards.map((d) => [d.id, d.name]))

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

  return (
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <Card size="sm">
        <CardHeader>
          <CardTitle>Tabs</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {dashboards.map((d, index) => (
            <div key={d.id} className="flex items-center gap-2">
              {/* order is the strip order; the first tab is the default one */}
              <div className="flex flex-col">
                <Button variant="ghost" size="icon-sm" className="h-5" aria-label={`Move ${d.name} up`} title="Move up" disabled={index === 0}
                  onClick={() => { const next = [...dashboards]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; saveDashboards(next) }}>
                  <ChevronUp />
                </Button>
                <Button variant="ghost" size="icon-sm" className="h-5" aria-label={`Move ${d.name} down`} title="Move down" disabled={index === dashboards.length - 1}
                  onClick={() => { const next = [...dashboards]; [next[index + 1], next[index]] = [next[index], next[index + 1]]; saveDashboards(next) }}>
                  <ChevronDown />
                </Button>
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{d.name}</div>
                {index === 0 ? <div className="text-muted-foreground text-xs">Default tab, cannot be deleted</div> : null}
              </div>
              <Button variant="outline" size="icon" aria-label={`Rename ${d.name}`} title="Rename tab"
                onClick={() => setTabDialog({ tab: d })}>
                <Pencil />
              </Button>
              {index !== 0 && (
                <Button variant="outline" size="icon" aria-label={`Delete ${d.name}`} title="Delete tab (its cards move to the default tab)"
                  onClick={() => deleteTab(d.id)}>
                  <Trash2 />
                </Button>
              )}
            </div>
          ))}
          <Separator className="my-1" />
          <Button className="self-start" onClick={() => setTabDialog({ tab: null })}><Plus data-icon="inline-start" />Add tab</Button>
        </CardContent>
      </Card>

      <Card size="sm">
        <CardHeader>
          <CardTitle>Bookmarks</CardTitle>
          <CardDescription>An icon and a link, opens in a new tab</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {bookmarks.map((bm) => (
            <div key={bm.id} className="flex items-center gap-3">
              <BookmarkThumb icon={bm.icon} name={bm.name} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{bm.name || bm.url}</div>
                <div className="text-muted-foreground truncate text-xs">{bm.url}</div>
              </div>
              <Select
                items={dashItems}
                value={addTarget[bm.id] || dashboards[0].id}
                onValueChange={(v: any) => setAddTarget((t) => ({ ...t, [bm.id]: v }))}
              >
                <SelectTrigger className="w-28" aria-label="Which tab to add it to"><SelectValue /></SelectTrigger>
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
              <Button variant="outline" size="icon" aria-label={`Edit ${bm.name || 'bookmark'}`} title="Edit bookmark"
                onClick={() => setBmDialog({ bm })}>
                <Pencil />
              </Button>
              <Button variant="outline" size="icon" aria-label={`Delete ${bm.name || 'bookmark'}`} title="Delete bookmark"
                onClick={async () => {
                  await saveDashboards(currentDashboards(), getState().config.bookmarks.filter((b: any) => b.id !== bm.id))
                }}>
                <Trash2 />
              </Button>
            </div>
          ))}
          {bookmarks.length ? <Separator className="my-1" /> : null}
          <Button className="self-start" onClick={() => setBmDialog({ bm: null })}><Plus data-icon="inline-start" />Add bookmark</Button>
        </CardContent>
      </Card>

      <Card size="sm">
        <CardHeader>
          <CardTitle>Web pages</CardTitle>
          <CardDescription>A page embedded in a card</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {webPages.map((p) => (
            <div key={p.id} className="flex items-center gap-3">
              <span className="bg-muted text-muted-foreground grid size-8 shrink-0 place-items-center rounded-md border"><Globe className="size-4" /></span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{p.url || 'No URL set yet'}</div>
                <div className="text-muted-foreground truncate text-xs">On {p.tabs.join(', ')}</div>
              </div>
              <Button variant="outline" size="icon" aria-label="Edit web page" title="Edit the URL"
                onClick={() => setWpDialog({ page: { id: p.id, url: p.url } })}>
                <Pencil />
              </Button>
              <Button variant="outline" size="icon" aria-label="Delete web page" title="Remove this web page from every tab"
                onClick={async () => {
                  if (await saveDashboards(currentDashboards().map((d) => ({ ...d, layout: d.layout.filter((n: any) => n.id !== p.id) })))) {
                    await deleteCardSettings(p.id)
                  }
                }}>
                <Trash2 />
              </Button>
            </div>
          ))}
          {webPages.length ? <Separator className="my-1" /> : null}
          <Button className="self-start" onClick={() => setWpDialog({ page: null })}><Plus data-icon="inline-start" />Add web page</Button>
        </CardContent>
      </Card>

      <Card size="sm">
        <CardHeader>
          <CardTitle>Search bars</CardTitle>
          <CardDescription>A search box in a card</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {searchBars.map((b) => (
            <div key={b.id} className="flex items-center gap-3">
              <span className="bg-muted text-muted-foreground grid size-8 shrink-0 place-items-center rounded-md border"><Search className="size-4" /></span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{b.placeholder || 'Search…'}</div>
                <div className="text-muted-foreground truncate text-xs">{b.url || 'No URL set yet'} · On {b.tabs.join(', ')}</div>
              </div>
              <Button variant="outline" size="icon" aria-label="Edit search bar" title="Edit the engine and placeholder"
                onClick={() => setSbDialog({ bar: { id: b.id, url: b.url, placeholder: b.placeholder } })}>
                <Pencil />
              </Button>
              <Button variant="outline" size="icon" aria-label="Delete search bar" title="Remove this search bar from every tab"
                onClick={async () => {
                  if (await saveDashboards(currentDashboards().map((d) => ({ ...d, layout: d.layout.filter((n: any) => n.id !== b.id) })))) {
                    await deleteCardSettings(b.id)
                  }
                }}>
                <Trash2 />
              </Button>
            </div>
          ))}
          {searchBars.length ? <Separator className="my-1" /> : null}
          <Button className="self-start" onClick={() => setSbDialog({ bar: null })}><Plus data-icon="inline-start" />Add search bar</Button>
        </CardContent>
      </Card>

      {tabDialog ? <TabDialog key={tabDialog.tab?.id || 'new'} tab={tabDialog.tab} onClose={() => setTabDialog(null)} /> : null}
      {bmDialog ? <BookmarkDialog key={bmDialog.bm?.id || 'new'} bm={bmDialog.bm} onClose={() => setBmDialog(null)} /> : null}
      {wpDialog ? <WebPageDialog key={wpDialog.page?.id || 'new'} page={wpDialog.page} onClose={() => setWpDialog(null)} /> : null}
      {sbDialog ? <SearchBarDialog key={sbDialog.bar?.id || 'new'} bar={sbDialog.bar} onClose={() => setSbDialog(null)} /> : null}
    </div>
  )
}
