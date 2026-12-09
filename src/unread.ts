import { useEffect, useState } from "react"
import { api } from "./api"

/**
 * How many alerts are unread: one number for the whole app (the More tab's badge, the bell on Home, the Alerts screen). The tabs ask for it (app/(tabs)/_layout.tsx) when the app
 * opens, every minute while it is open and when a notification arrives; the Alerts screen passes on what it loads itself.
 */
let unread = 0
let asking: Promise<void> | null = null
const listeners = new Set<(n: number) => void>()

export function setUnread(n: number) {
  if (n === unread) return
  unread = n
  listeners.forEach((l) => l(n))
}

/** Ask the server now (a request already on its way is shared). */
export function refreshUnread(): Promise<void> {
  asking ??= api.notices(1).then((r) => setUnread(r.unread)).catch(() => { /* the next look tries again */ }).finally(() => { asking = null })
  return asking
}

export function useUnread() {
  const [n, setN] = useState(unread)
  useEffect(() => { listeners.add(setN); setN(unread); return () => { listeners.delete(setN) } }, [])
  return n
}
