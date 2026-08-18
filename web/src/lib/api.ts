export async function getConfig(): Promise<any> {
  const res = await fetch('/api/config')
  if (!res.ok) throw new Error('config fetch failed')
  return res.json()
}

// POST /api/config merges only the sections present in the body.
export async function postConfig(sections: Record<string, any>): Promise<any> {
  const res = await fetch('/api/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sections),
  })
  if (!res.ok) throw new Error('config save failed')
  return res.json()
}

export async function getData(): Promise<any> {
  const res = await fetch('/api/data')
  if (!res.ok) throw new Error('data fetch failed')
  return res.json()
}

export function runTask(id: string): Promise<any> {
  return fetch(`/api/tasks/${id}/run`, { method: 'POST' }).then((r) => r.json())
}

export function testConnection(service: string, url: string, apiKey: string): Promise<any> {
  return fetch('/api/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ service, url, apiKey }),
  }).then((r) => r.json())
}

export function requestAction(id: string | number, action: 'approve' | 'decline'): Promise<any> {
  return fetch(`/api/requests/${id}/${action}`, { method: 'POST' }).then((r) => r.json())
}

export function runSpeedtest(): Promise<any> {
  return fetch('/api/speedtest/run', { method: 'POST' }).then((r) => r.json())
}

export function testAllIndexers(): Promise<any> {
  return fetch('/api/indexers/testall', { method: 'POST' }).then((r) => r.json())
}

export function artUrl(thumb: string, w: number, h: number): string {
  return `/api/art?img=${encodeURIComponent(thumb)}&w=${w}&h=${h}`
}
