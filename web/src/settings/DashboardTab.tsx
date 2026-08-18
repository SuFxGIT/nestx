import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { X } from 'lucide-react'
import {
  useStore, getState, notify, currentDashboards, saveDashboards, placeInLayout, uid, BOOKMARK_SIZE,
} from '@/lib/store'

export function DashboardTab() {
  useStore((s) => s.config)
  const dashboards = currentDashboards()
  const bookmarks = getState().config.bookmarks as any[]

  const [newTab, setNewTab] = useState('')
  const [bmName, setBmName] = useState('')
  const [bmUrl, setBmUrl] = useState('')
  const [bmIcon, setBmIcon] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const [addTarget, setAddTarget] = useState<Record<string, string>>({})

  const addTab = async () => {
    const name = newTab.trim().slice(0, 40)
    if (!name) { notify('Give the tab a name first'); return }
    if (currentDashboards().length >= 12) { notify('That’s the limit — 12 tabs'); return }
    if (await saveDashboards([...currentDashboards(), { id: uid(), name, layout: [] }])) {
      notify(`Tab “${name}” added`)
      setNewTab('')
    }
  }

  const renameTab = async (id: string, name: string) => {
    const trimmed = name.trim().slice(0, 40)
    if (!trimmed) return
    const next = currentDashboards().map((x) => (x.id === id ? { ...x, name: trimmed } : x))
    if (await saveDashboards(next)) notify('Tab renamed')
  }

  const deleteTab = async (id: string) => {
    const all = currentDashboards()
    const victim = all.find((x) => x.id === id)
    if (!victim) return
    const target = all[0]
    let targetLayout = target.layout
    for (const n of victim.layout) {
      if (targetLayout.some((t: any) => t.id === n.id)) continue
      targetLayout = placeInLayout(targetLayout, n.id, { w: n.w, h: n.h })
    }
    const next = all.filter((x) => x.id !== id).map((x, i) => (i === 0 ? { ...x, layout: targetLayout } : x))
    if (await saveDashboards(next)) {
      try { if (localStorage.getItem('nestx-dash') === id) localStorage.removeItem('nestx-dash') } catch {}
      notify(`Tab deleted — its cards moved to ${target.name}`)
    }
  }

  const pickIcon = (file: File | undefined) => {
    if (!file) return
    if (file.size > 150 * 1024) {
      notify('Pick an image under 150 KB — favicons and small PNGs work best')
      if (fileRef.current) fileRef.current.value = ''
      return
    }
    const reader = new FileReader()
    reader.onload = () => setBmIcon(String(reader.result || ''))
    reader.readAsDataURL(file)
  }

  const addBookmark = async () => {
    const url = bmUrl.trim()
    if (!/^https?:\/\//i.test(url)) { notify('Enter a full URL, starting with http:// or https://'); return }
    const next = [...getState().config.bookmarks, { id: uid(), name: bmName.trim().slice(0, 40), url, icon: bmIcon }]
    if (await saveDashboards(currentDashboards(), next)) {
      notify('Bookmark added')
      setBmName(''); setBmUrl(''); setBmIcon('')
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <>
      <h2 className="appearance-h">Tabs</h2>
      <p className="integrations-note">Dashboard tabs appear as a strip above the grid. Renaming saves as you leave the field.</p>
      <div className="task-list">
        {dashboards.map((d, index) => (
          <div key={d.id} className="task-row">
            <div className="field grow">
              <label>{index === 0 ? 'Default tab (cannot be deleted)' : 'Tab name'}</label>
              <Input defaultValue={d.name} aria-label="Tab name" onBlur={(e) => { if (e.target.value.trim() !== d.name) renameTab(d.id, e.target.value) }}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLElement).blur() }} />
            </div>
            {index !== 0 && <Button variant="outline" size="sm" className="head-btn" onClick={() => deleteTab(d.id)}>Delete</Button>}
          </div>
        ))}
        <div className="task-row">
          <div className="field grow">
            <label>Add a tab</label>
            <Input value={newTab} placeholder="e.g. Media" onChange={(e) => setNewTab(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') addTab() }} />
          </div>
          <Button onClick={addTab}>Add tab</Button>
        </div>
      </div>

      <div className="appearance-block">
        <h2 className="appearance-h">Bookmarks</h2>
        <p className="integrations-note">A bookmark is an icon-and-link tile you can place on any tab. It opens in a new browser tab.</p>
        <div className="task-list">
          <div className="widget-row">
            <div className="widget-row-head">
              <div className="field grow">
                <label>Name</label>
                <Input value={bmName} placeholder="e.g. Unraid" onChange={(e) => setBmName(e.target.value)} />
              </div>
              <div className="field grow">
                <label>URL</label>
                <Input type="url" value={bmUrl} placeholder="https://192.168.1.10" spellCheck={false} onChange={(e) => setBmUrl(e.target.value)} />
              </div>
            </div>
            <div className="widget-row-body">
              <div className="bm-preview">{bmIcon ? <img src={bmIcon} alt="" /> : '?'}</div>
              <div className="field grow">
                <label>Icon (optional, under 150 KB)</label>
                <input ref={fileRef} type="file" accept="image/*" className="bm-file" aria-label="Bookmark icon"
                  onChange={(e) => pickIcon(e.target.files?.[0])} />
              </div>
              <Button onClick={addBookmark}>Add bookmark</Button>
            </div>
          </div>

          {bookmarks.map((bm) => (
            <div key={bm.id} className="task-row">
              {bm.icon ? <img className="bm-thumb" src={bm.icon} alt="" /> : <div className="bm-thumb bm-noicon">{(bm.name || '?')[0]}</div>}
              <div className="task-info">
                <div className="card-title">{bm.name || bm.url}</div>
                <div className="card-sub">{bm.url}</div>
              </div>
              <select className="select" aria-label="Which tab to add it to" value={addTarget[bm.id] || dashboards[0].id}
                onChange={(e) => setAddTarget((t) => ({ ...t, [bm.id]: e.target.value }))}>
                {dashboards.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              <Button variant="outline" size="sm" className="head-btn" onClick={async () => {
                const dashId = addTarget[bm.id] || dashboards[0].id
                const dash = currentDashboards().find((d) => d.id === dashId)
                if (dash && dash.layout.some((n: any) => n.id === `bm-${bm.id}`)) { notify('Already on that tab'); return }
                const next = currentDashboards().map((d) => d.id === dashId
                  ? { ...d, layout: placeInLayout(d.layout, `bm-${bm.id}`, BOOKMARK_SIZE) }
                  : d)
                if (await saveDashboards(next)) notify(`Added to ${dash?.name || 'tab'}`)
              }}>Add</Button>
              <button type="button" className="req-btn decline" title="Delete bookmark" aria-label={`Delete ${bm.name || 'bookmark'}`}
                onClick={async () => {
                  const next = getState().config.bookmarks.filter((b: any) => b.id !== bm.id)
                  if (await saveDashboards(currentDashboards(), next)) notify('Bookmark deleted')
                }}>
                <X className="size-3" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </>
  )
}
