import { useEffect } from 'react'
import { Toaster } from '@/components/ui/toast'
import { TopBar } from '@/components/TopBar'
import { DashboardPage } from '@/dashboard/DashboardPage'
import { SettingsPage } from '@/settings/SettingsPage'
import { registerBeacon } from '@/lib/layout'
import { boot, useStore } from '@/lib/store'

let bootStarted = false

export default function App() {
  const route = useStore((s) => s.route)
  const booted = useStore((s) => s.booted)

  useEffect(() => {
    if (bootStarted) return
    bootStarted = true
    boot()
    registerBeacon()
  }, [])

  return (
    <>
      <TopBar />
      {booted ? (route === 'settings' ? <SettingsPage /> : <DashboardPage />) : null}
      <Toaster />
    </>
  )
}
